// Cross-subsystem V7 synthesis — developer tooling posture.

import { makeFeature } from './helpers.js';

export function aggregateV7Health(features = {}) {
  const statuses = Object.values(features).map(f => f.status);
  if (!statuses.length) return { score: 0, level: 'unknown', counts: {} };
  const counts = statuses.reduce((acc, s) => {
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const weights = { ok: 100, info: 88, warning: 55, error: 15, unavailable: 40 };
  const total = statuses.reduce((sum, s) => sum + (weights[s] ?? 50), 0);
  const score = Math.round(total / statuses.length);
  const level = score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'critical';
  return { score, level, counts };
}

export function deriveSignalsFromSnapshots(moduleResults = []) {
  const signals = [];
  for (const mod of moduleResults) {
    for (const [id, feat] of Object.entries(mod.features ?? {})) {
      if (feat.status === 'error' || feat.status === 'warning') {
        signals.push({
          moduleKey: mod.moduleKey,
          id: Number.parseInt(id, 10),
          status: feat.status,
          narrative: feat.narrative,
        });
      }
    }
  }
  return signals;
}

export function explainV7Query(query = '', features = {}) {
  const tokens = String(query).toLowerCase().split(/\s+/).filter(t => t.length > 2);
  if (!tokens.length) return { summary: 'Empty query', hits: [] };
  const hits = [];
  for (const [id, feat] of Object.entries(features)) {
    const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
    if (tokens.some(t => blob.includes(t))) {
      hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
    }
  }
  return {
    summary: hits.length
      ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
      : 'No matching V7 narratives for query.',
    hits: hits.slice(0, 20),
  };
}

export function synthesizeTracingPosture(snapshots = []) {
  const perf = snapshots.find(s => s.moduleKey === 'perf-tooling');
  const ebpf = snapshots.find(s => s.moduleKey === 'ebpf-bcc');
  const trace = snapshots.find(s => s.moduleKey === 'kernel-tracing');
  const warnings = [];
  for (const mod of [perf, ebpf, trace]) {
    for (const feat of Object.values(mod?.features ?? {})) {
      if (feat.status === 'warning' || feat.status === 'error') warnings.push(feat.narrative);
    }
  }
  return makeFeature(
    warnings.length ? 'warning' : 'ok',
    { perf: perf?.available, ebpf: ebpf?.available, tracing: trace?.available, warnings: warnings.slice(0, 8) },
    warnings.length ? `Tracing posture: ${warnings.length} signal(s)` : 'perf / eBPF / ftrace tooling posture looks calm',
    warnings.slice(0, 3),
  );
}

export function synthesizeDevSandboxPosture(snapshots = []) {
  const ns = snapshots.find(s => s.moduleKey === 'namespaces');
  const cg = snapshots.find(s => s.moduleKey === 'cgroups-dev');
  const sec = snapshots.find(s => s.moduleKey === 'security-controls');
  const sand = snapshots.find(s => s.moduleKey === 'sandboxing');
  return makeFeature(
    'info',
    { namespaces: ns?.available, cgroups: cg?.available, security: sec?.available, sandboxing: sand?.available },
    'Dev sandbox posture: namespaces, cgroups, capabilities/seccomp, sandbox tools sampled',
    [],
  );
}

export async function collectCrossSubsystemV7Intelligence({ snapshots = [], query } = {}) {
  const allFeatures = {};
  for (const mod of snapshots) Object.assign(allFeatures, mod.features ?? {});
  const signals = deriveSignalsFromSnapshots(snapshots);
  const health = aggregateV7Health(allFeatures);
  const tracing = synthesizeTracingPosture(snapshots);
  const sandbox = synthesizeDevSandboxPosture(snapshots);
  return {
    available: true,
    features: {},
    health,
    signals: signals.slice(0, 60),
    tracing,
    sandbox,
    explain: query ? explainV7Query(query, allFeatures) : null,
    aggregate: {
      health,
      warningCount: signals.filter(s => s.status === 'warning').length,
      errorCount: signals.filter(s => s.status === 'error').length,
      topSignals: signals.slice(0, 15),
      modules: snapshots.map(s => s.moduleKey),
    },
  };
}
