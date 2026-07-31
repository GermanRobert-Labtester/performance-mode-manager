// Service tree rendering, cycle detection, and deadlock analysis.

import type {
  ServiceGraph,
  ServiceGraphNode,
  ServiceTreeNode,
  ServiceUnit,
  SystemdJob,
  StartupIssue,
} from './service-graph-intelligence.js';

export function assessRemovableSafety(unit: Pick<ServiceGraphNode, 'name' | 'deps'>) {
  const name = String(unit?.name ?? '');
  if (/\.target$|systemd-|dbus|polkit|NetworkManager|sddm|gdm|kwin|plasma|pipewire|user@/.test(name)) {
    return { safe: false, reason: 'Core desktop/session dependency' };
  }
  if ((unit.deps?.requiredBy?.length ?? 0) > 2) {
    return { safe: false, reason: 'Multiple dependents' };
  }
  return { safe: true, reason: 'Likely optional — verify with systemctl disable --dry-run' };
}

export function buildServiceTree(graph: ServiceGraph, root = 'graphical.target', maxDepth = 6): ServiceTreeNode | null {
  const visited = new Set<string>();

  function walk(name: string, depth: number): ServiceTreeNode | null {
    if (depth > maxDepth || visited.has(name)) return null;
    visited.add(name);
    const node = graph.get(name);
    if (!node) return { name, missing: true, children: [] };
    const children = (node.children ?? [])
      .sort((a, b) => (graph.get(b)?.durationMs ?? 0) - (graph.get(a)?.durationMs ?? 0))
      .map(c => walk(c, depth + 1))
      .filter((child): child is ServiceTreeNode => child !== null);
    return {
      name,
      durationMs: node.durationMs ?? 0,
      active: node.active,
      description: node.deps?.description ?? node.description ?? null,
      onCriticalPath: node.onCriticalPath ?? false,
      removable: assessRemovableSafety(node),
      children,
    };
  }

  return walk(root, 0);
}

export function markCriticalPathNodes(graph: ServiceGraph, criticalUnits: readonly string[] = []): ServiceGraph {
  for (const name of criticalUnits) {
    const node = graph.get(name);
    if (node) node.onCriticalPath = true;
  }
  return graph;
}

export function findDependencyCycles(graph: ServiceGraph): string[][] {
  const cycles: string[][] = [];
  const visited = new Set<string>();
  const stack = new Set<string>();

  function dfs(name: string, path: readonly string[]): void {
    if (stack.has(name)) {
      cycles.push([...path, name]);
      return;
    }
    if (visited.has(name)) return;
    visited.add(name);
    stack.add(name);
    const node = graph.get(name);
    for (const parent of node?.parents ?? []) dfs(parent, [...path, name]);
    stack.delete(name);
  }

  for (const name of graph.keys()) dfs(name, []);
  return cycles;
}

export function computeCriticalPath(units: readonly ServiceUnit[] = [], target = 'graphical.target') {
  const byName = new Map(units.map(u => [u.name, u]));
  const path: Array<{ name: string; durationMs: number; description: string | null }> = [];
  let current: string | null = target;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const unit = byName.get(current);
    if (!unit) break;
    path.unshift({
      name: current,
      durationMs: unit.durationMs ?? 0,
      description: unit.deps?.description ?? null,
    });
    const blockers = (unit.deps.after ?? []).filter(a => byName.has(a));
    current = blockers.sort((a, b) =>
      (byName.get(b)?.durationMs ?? 0) - (byName.get(a)?.durationMs ?? 0))[0] ?? null;
  }
  const totalMs = path.reduce((sum, p) => sum + (p.durationMs ?? 0), 0);
  return { path, totalMs, target, unitNames: path.map(p => p.name) };
}

export function renderServiceTreeAscii(node: ServiceTreeNode, indent = 0, maxLines = 40): string[] {
  const lines: string[] = [];
  const prefix = '  '.repeat(indent);
  const marker = node.onCriticalPath ? '●' : '○';
  const dur = node.durationMs ? ` ${node.durationMs.toFixed(0)}ms` : '';
  lines.push(`${prefix}${marker} ${node.name}${dur}`);
  for (const child of node.children ?? []) {
    if (lines.length >= maxLines) {
      lines.push(`${prefix}  …`);
      break;
    }
    lines.push(...renderServiceTreeAscii(child, indent + 1, maxLines - lines.length));
  }
  return lines;
}

export function detectStartupDeadlocks({ failed = [], stalledJobs = [], cycles = [], units = [] }: {
  readonly failed?: ReadonlyArray<{ readonly name: string }>;
  readonly stalledJobs?: readonly SystemdJob[];
  readonly cycles?: readonly string[][];
  readonly units?: readonly ServiceUnit[];
}): StartupIssue[] {
  const issues: StartupIssue[] = [];
  for (const cycle of cycles) {
    issues.push({ type: 'circular_dependency', severity: 'critical', cycle });
  }
  for (const unit of failed) {
    issues.push({ type: 'failed_unit', severity: 'critical', unit: unit.name });
  }
  for (const job of stalledJobs) {
    issues.push({ type: 'stalled_job', severity: 'warning', job });
  }
  for (const unit of units) {
    if (typeof unit.timeoutStartSec !== 'number' || !Number.isFinite(unit.timeoutStartSec)) continue;
    const ratio = (unit.durationMs ?? 0) / (unit.timeoutStartSec * 1000);
    if (unit.durationMs > 0 && ratio >= 0.8) {
      issues.push({
        type: 'near_timeout',
        severity: 'warning',
        unit: unit.name,
        ratio,
        timeoutStartSec: unit.timeoutStartSec,
      });
    }
    if (unit.socketActivated && !unit.socketActive) {
      issues.push({ type: 'socket_inactive', severity: 'warning', unit: unit.name });
    }
  }
  return issues;
}
