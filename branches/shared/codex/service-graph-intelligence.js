// systemd service dependency DAG, critical path, interactive tree, deadlock detection.

export function parseSystemdUnitDeps(text) {
  const getList = key => {
    const m = new RegExp(`^${key}=(.+)$`, 'm').exec(String(text ?? ''));
    if (!m) return [];
    return m[1].split(/\s+/).filter(Boolean);
  };
  const getVal = key => {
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

export function parseSystemdAnalyzeBlame(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^([\d.]+)([ms]?)\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    let ms = Number.parseFloat(m[1]);
    if (m[2] === 's' && !line.includes('ms')) ms *= 1000;
    rows.push({ durationMs: ms, unit: m[3] });
  }
  return rows;
}

export function parseSystemdAnalyzeCriticalChain(text) {
  const chain = [];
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

export function parseSystemdListJobs(text) {
  const jobs = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    jobs.push({ jobId: cols[0], unit: cols[1], type: cols[2], state: cols[3] });
  }
  return jobs.filter(j => j.state === 'running' || j.state === 'waiting');
}

export function parseSocketActivation(showText, unitName) {
  const socketUnit = unitName.replace(/\.service$/, '.socket');
  const triggeredBy = /TriggeredBy=(\S+)/.exec(String(showText ?? ''));
  const active = /ActiveState=active/.test(showText ?? '');
  return {
    socketActivated: Boolean(triggeredBy),
    socketUnit: triggeredBy?.[1] ?? socketUnit,
    socketActive: active,
  };
}

export function buildDependencyGraph(units = []) {
  const nodes = new Map();
  for (const unit of units) {
    nodes.set(unit.name, { ...unit, children: [], parents: [] });
  }
  for (const unit of units) {
    const node = nodes.get(unit.name);
    if (!node) continue;
    for (const dep of [...unit.deps.after, ...unit.deps.requires, ...unit.deps.wants]) {
      const parent = nodes.get(dep);
      if (parent) {
        if (!parent.children.includes(unit.name)) parent.children.push(unit.name);
        if (!node.parents.includes(dep)) node.parents.push(dep);
      }
    }
  }
  return nodes;
}

export function buildServiceTree(graph, root = 'graphical.target', maxDepth = 6) {
  const visited = new Set();

  function walk(name, depth) {
    if (depth > maxDepth || visited.has(name)) return null;
    visited.add(name);
    const node = graph.get(name);
    if (!node) return { name, missing: true, children: [] };
    const children = (node.children ?? [])
      .sort((a, b) => (graph.get(b)?.durationMs ?? 0) - (graph.get(a)?.durationMs ?? 0))
      .map(c => walk(c, depth + 1))
      .filter(Boolean);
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

export function assessRemovableSafety(unit) {
  const name = String(unit?.name ?? '');
  if (/\.target$|systemd-|dbus|polkit|NetworkManager|sddm|gdm|kwin|plasma|pipewire|user@/.test(name)) {
    return { safe: false, reason: 'Core desktop/session dependency' };
  }
  if ((unit.deps?.requiredBy?.length ?? 0) > 2) {
    return { safe: false, reason: 'Multiple dependents' };
  }
  return { safe: true, reason: 'Likely optional — verify with systemctl disable --dry-run' };
}

export function markCriticalPathNodes(graph, criticalUnits = []) {
  for (const name of criticalUnits) {
    const node = graph.get(name);
    if (node) node.onCriticalPath = true;
  }
  return graph;
}

export function findDependencyCycles(graph) {
  const cycles = [];
  const visited = new Set();
  const stack = new Set();

  function dfs(name, path) {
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

export function computeCriticalPath(units = [], target = 'graphical.target') {
  const byName = new Map(units.map(u => [u.name, u]));
  const path = [];
  let current = target;
  const seen = new Set();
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
    current = blockers.sort((a, b) => (byName.get(b).durationMs ?? 0) - (byName.get(a).durationMs ?? 0))[0] ?? null;
  }
  const totalMs = path.reduce((sum, p) => sum + (p.durationMs ?? 0), 0);
  return { path, totalMs, target, unitNames: path.map(p => p.name) };
}

export function renderServiceTreeAscii(node, indent = 0, maxLines = 40) {
  const lines = [];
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

export function detectStartupDeadlocks({ failed = [], stalledJobs = [], cycles = [], units = [] }) {
  const issues = [];
  for (const cycle of cycles) {
    issues.push({ type: 'circular_dependency', severity: 'critical', cycle });
  }
  for (const unit of failed) {
    issues.push({ type: 'failed_unit', severity: 'critical', unit: unit.name ?? unit });
  }
  for (const job of stalledJobs) {
    issues.push({ type: 'stalled_job', severity: 'warning', job });
  }
  for (const unit of units) {
    if (!Number.isFinite(unit.timeoutStartSec)) continue;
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