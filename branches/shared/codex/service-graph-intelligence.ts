// systemd service dependency DAG, critical path, interactive tree, deadlock detection.

export interface SystemdUnitDependencies {
  readonly after: string[];
  readonly before: string[];
  readonly requires: string[];
  readonly wants: string[];
  readonly bindsTo: string[];
  readonly partOf: string[];
  readonly requiredBy?: string[];
  readonly description: string | null;
  readonly activeState: string | null;
  readonly subState: string | null;
  readonly unitFileState: string | null;
}

export interface ServiceUnit {
  readonly name: string;
  readonly active: boolean;
  readonly durationMs: number;
  readonly timeoutStartSec: number | null;
  readonly deps: SystemdUnitDependencies;
  readonly description?: string | null;
  readonly socketActivated?: boolean;
  readonly socketActive?: boolean;
  readonly socketUnit?: string;
}

export interface ServiceGraphNode extends ServiceUnit {
  readonly children: string[];
  readonly parents: string[];
  onCriticalPath?: boolean;
}

export type ServiceGraph = Map<string, ServiceGraphNode>;

export interface ServiceTreeNode {
  readonly name: string;
  readonly missing?: true;
  readonly durationMs?: number;
  readonly active?: boolean;
  readonly description?: string | null;
  readonly onCriticalPath?: boolean;
  readonly removable?: { readonly safe: boolean; readonly reason: string };
  readonly children: ServiceTreeNode[];
}

export interface SystemdJob {
  readonly jobId: string;
  readonly unit: string;
  readonly type: string;
  readonly state: string;
}

export function parseSystemdUnitDeps(text: unknown): SystemdUnitDependencies {
  const getList = (key: string): string[] => {
    const m = new RegExp(`^${key}=(.+)$`, 'm').exec(String(text ?? ''));
    if (!m) return [];
    return m[1].split(/\s+/).filter(Boolean);
  };
  const getVal = (key: string): string | null => {
    const m = new RegExp(`^${key}=(.+)$`, 'm').exec(String(text ?? ''));
    return m ? m[1].trim() : null;
  };
  return {
    after: getList('After'),
    before: getList('Before'),
    requires: getList('Requires'),
    wants: getList('Wants'),
    bindsTo: getList('BindsTo'),
    partOf: getList('PartOf'),
    description: getVal('Description'),
    activeState: getVal('ActiveState'),
    subState: getVal('SubState'),
    unitFileState: getVal('UnitFileState'),
  };
}

export function parseSystemdAnalyzeBlame(text: unknown): Array<{ durationMs: number; unit: string }> {
  const rows: Array<{ durationMs: number; unit: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^([\d.]+)([ms]?)\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    let ms = Number.parseFloat(m[1]);
    if (m[2] === 's' && !line.includes('ms')) ms *= 1000;
    rows.push({ durationMs: ms, unit: m[3] });
  }
  return rows;
}

export function parseSystemdAnalyzeCriticalChain(text: unknown) {
  const chain: Array<{ unit: string; active: string | null; running: string | null; time: string | null }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*└─(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line)
      ?? /^\s*●\s*(\S+)\s+-/.exec(line);
    if (!m) continue;
    if (m.length >= 5) {
      chain.push({
        unit: m[1],
        active: m[2],
        running: m[3],
        time: m[4],
      });
    } else {
      chain.push({ unit: m[1], active: null, running: null, time: null });
    }
  }
  return chain;
}

export function parseSystemdListJobs(text: unknown): SystemdJob[] {
  const jobs: SystemdJob[] = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    jobs.push({ jobId: cols[0], unit: cols[1], type: cols[2], state: cols[3] });
  }
  return jobs.filter(j => j.state === 'running' || j.state === 'waiting');
}

export function parseSocketActivation(showText: unknown, unitName: string) {
  const socketUnit = unitName.replace(/\.service$/, '.socket');
  const triggeredBy = /TriggeredBy=(\S+)/.exec(String(showText ?? ''));
  const active = /ActiveState=active/.test(String(showText ?? ''));
  return {
    socketActivated: Boolean(triggeredBy),
    socketUnit: triggeredBy?.[1] ?? socketUnit,
    socketActive: active,
  };
}

function linkDependencyEdges(nodes: ServiceGraph, unit: ServiceUnit): void {
  const node = nodes.get(unit.name);
  if (!node) return;
  const deps = [...unit.deps.after, ...unit.deps.requires, ...unit.deps.wants];
  for (const dep of deps) {
    const parent = nodes.get(dep);
    if (!parent) continue;
    if (!parent.children.includes(unit.name)) parent.children.push(unit.name);
    if (!node.parents.includes(dep)) node.parents.push(dep);
  }
}

export function buildDependencyGraph(units: readonly ServiceUnit[] = []): ServiceGraph {
  const nodes: ServiceGraph = new Map();
  for (const unit of units) {
    nodes.set(unit.name, { ...unit, children: [], parents: [] });
  }
  for (const unit of units) {
    linkDependencyEdges(nodes, unit);
  }
  return nodes;
}

export interface StartupIssue {
  readonly type: 'circular_dependency' | 'failed_unit' | 'stalled_job' | 'near_timeout' | 'socket_inactive';
  readonly severity: 'critical' | 'warning';
  readonly cycle?: readonly string[];
  readonly unit?: string;
  readonly job?: SystemdJob;
  readonly ratio?: number;
  readonly timeoutStartSec?: number;
}

export {
  buildServiceTree,
  assessRemovableSafety,
  markCriticalPathNodes,
  findDependencyCycles,
  computeCriticalPath,
  renderServiceTreeAscii,
  detectStartupDeadlocks,
} from './service-graph-tree.js';
