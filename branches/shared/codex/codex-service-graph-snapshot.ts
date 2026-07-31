// Service graph snapshot for Codex diagnostics.

import { mapWithConcurrency, DEFAULT_IO_CONCURRENCY } from '../async-pool.js';
import {
  buildDependencyGraph, buildServiceTree, computeCriticalPath, detectStartupDeadlocks,
  findDependencyCycles, markCriticalPathNodes, parseSocketActivation, parseSystemdAnalyzeBlame,
  parseSystemdAnalyzeCriticalChain, parseSystemdListJobs, parseSystemdUnitDeps, renderServiceTreeAscii,
} from './service-graph-intelligence.js';

type CmdFn = (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;

export async function collectServiceGraphSnapshot(cmd: CmdFn) {
  const [blameText, chainText, listText, jobsText, failedText] = await Promise.all([
    cmd('systemd-analyze', ['blame', '--no-pager']),
    cmd('systemd-analyze', ['critical-chain', 'graphical.target', '--no-pager']),
    cmd('systemctl', ['list-units', '--type=service', '--all', '--no-pager', '--no-legend']),
    cmd('systemctl', ['list-jobs', '--no-pager']),
    cmd('systemctl', ['--failed', '--no-pager', '--no-legend']),
  ]);

  const blameRows = parseSystemdAnalyzeBlame(blameText ?? '');
  const blameByUnit = new Map(blameRows.map(r => [r.unit, r.durationMs]));
  const criticalChain = parseSystemdAnalyzeCriticalChain(chainText ?? '');

  const unitNames = String(listText ?? '').split('\n').slice(0, 80)
    .map(line => line.trim().split(/\s+/)[0])
    .filter((name): name is string => Boolean(name));
  const units = await mapWithConcurrency(unitNames, DEFAULT_IO_CONCURRENCY, async name => {
    const show = await cmd('systemctl', ['show', name,
      '--property=After,Before,Requires,Wants,BindsTo,PartOf,Description,ActiveState,SubState,UnitFileState,TimeoutStartUSec,TriggeredBy']);
    const deps = parseSystemdUnitDeps(show);
    const timeoutUs = /TimeoutStartUSec=(\d+)/.exec(show ?? '');
    const socket = parseSocketActivation(show, name);
    return {
      name,
      active: deps.activeState === 'active',
      durationMs: blameByUnit.get(name) ?? 0,
      timeoutStartSec: timeoutUs ? Number.parseInt(timeoutUs[1], 10) / 1_000_000 : null,
      deps,
      ...socket,
    };
  });

  const graph = buildDependencyGraph(units);
  const criticalPath = computeCriticalPath(units);
  markCriticalPathNodes(graph, criticalPath.unitNames ?? []);
  const tree = buildServiceTree(graph);
  const treeAscii = tree ? renderServiceTreeAscii(tree) : [];

  const stalledJobs = parseSystemdListJobs(jobsText ?? '');
  const cycles = findDependencyCycles(graph);
  const failed = String(failedText ?? '').split('\n').filter(Boolean).map(l => ({ name: l.split(/\s+/)[0] }));
  const issues = detectStartupDeadlocks({ failed, stalledJobs, cycles, units });

  return {
    unitCount: units.length,
    blame: blameRows.slice(0, 20),
    criticalChain,
    cycles,
    criticalPath,
    tree,
    treeAscii,
    stalledJobs,
    issues,
  };
}
