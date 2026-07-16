// Cross-subsystem synthesis — features 151–160.

import { makeFeature } from './helpers.js';

export function classifyWorkload({ rtCount = 0, ioHeavy = 0, netSockets = 0, memPsi = null }) {
  if (rtCount > 4) return { id: 'low-latency', label: 'Low-latency / audio-like' };
  if (ioHeavy > 8) return { id: 'io-bound', label: 'I/O bound' };
  if (netSockets > 500) return { id: 'network-bound', label: 'Network bound' };
  if (memPsi && /some=0\.(\d{2,})/.test(memPsi)) return { id: 'memory-pressure', label: 'Memory pressure' };
  return { id: 'general-desktop', label: 'General desktop' };
}

export function buildRiskScore(snapshots = []) {
  let score = 0;
  const drivers = [];
  for (const snap of snapshots) {
    for (const feat of Object.values(snap.features ?? {})) {
      if (feat.status === 'error') { score += 15; drivers.push(feat.narrative); }
      else if (feat.status === 'warning') { score += 8; drivers.push(feat.narrative); }
    }
  }
  return {
    score: Math.min(100, score),
    level: score >= 60 ? 'critical' : score >= 30 ? 'warning' : 'ok',
    drivers: drivers.filter(Boolean).slice(0, 12),
  };
}

export function explainSnapshotNaturalLanguage(query, snapshot = {}) {
  const q = String(query ?? '').toLowerCase();
  const hits = [];
  for (const [id, feat] of Object.entries(snapshot.features ?? {})) {
    const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
    if (!q || q.split(/\s+/).some(tok => tok.length > 3 && blob.includes(tok))) {
      hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
    }
  }
  const summary = hits.length
    ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
    : 'No matching subsystem narratives for query.';
  return { query, hits: hits.slice(0, 10), summary };
}

export function predictChangeImpact(change = {}, impactDb = {}) {
  const key = change.key ?? change.param ?? 'unknown';
  const prior = impactDb[key] ?? impactDb[`sysctl:${key}`];
  return {
    key,
    confidence: prior?.confidence ?? 0.5,
    expectedDelta: prior?.delta ?? null,
    narrative: prior
      ? `Community prior for ${key}: ${prior.description ?? 'see impact DB'}`
      : `No prior impact data for ${key} — capture before/after metrics`,
  };
}

export function adviseHardwareLifecycle(deps = {}) {
  const smart = deps.smart ?? [];
  const fw = deps.firmware ?? [];
  const risks = [];
  for (const d of smart) {
    if (d.health !== 'PASSED' && d.health != null) risks.push(`SMART issue: ${d.device ?? d.model}`);
  }
  for (const f of fw) {
    if (f.upgradable) risks.push(`Firmware update available: ${f.name ?? f.device}`);
  }
  return {
    risks,
    narrative: risks.length ? risks.join('; ') : 'No immediate hardware lifecycle risks in provided deps',
  };
}

export function scanContainerBreakout(deps = {}) {
  const docker = deps.docker ?? {};
  const issues = [];
  if (docker.privileged?.length) issues.push(`${docker.privileged.length} privileged containers`);
  if (docker.hostNetwork?.length) issues.push(`${docker.hostNetwork.length} host-network containers`);
  if (docker.hostPid?.length) issues.push(`${docker.hostPid.length} host-PID containers`);
  return {
    issues,
    level: issues.length ? 'warning' : 'ok',
    narrative: issues.length ? issues.join('; ') : 'No high-risk container flags in snapshot',
  };
}

export function rankRemediationQueue(snapshots = []) {
  const queue = [];
  for (const snap of snapshots) {
    for (const [id, feat] of Object.entries(snap.features ?? {})) {
      if (feat.status === 'error' || feat.status === 'warning') {
        queue.push({
          featureId: Number.parseInt(id, 10),
          status: feat.status,
          narrative: feat.narrative,
          recommendations: feat.recommendations ?? [],
          priority: feat.status === 'error' ? 1 : 2,
        });
      }
    }
  }
  return queue.sort((a, b) => a.priority - b.priority).slice(0, 20);
}

export async function systemRiskDashboard(deps = {}) {
  const snapshots = deps.snapshots ?? [];
  const risk = buildRiskScore(snapshots);
  const queue = rankRemediationQueue(snapshots);
  const available = snapshots.length > 0;
  return {
    available,
    features: {
      151: makeFeature(
        risk.level === 'critical' ? 'error' : risk.level,
        risk,
        `System risk score ${risk.score}/100`,
        risk.drivers.slice(0, 3),
      ),
      158: makeFeature(
        'info',
        { subgraphs: snapshots.map(s => s.moduleKey).filter(Boolean) },
        `Correlated ${snapshots.length} subsystem snapshots`,
        [],
      ),
      159: makeFeature(
        queue.length ? 'warning' : 'ok',
        { queue },
        `${queue.length} remediation items queued by priority`,
        queue.slice(0, 3).flatMap(q => q.recommendations),
      ),
    },
  };
}

export async function performanceRegressionInvestigator(window = {}) {
  const before = window.before ?? {};
  const after = window.after ?? {};
  const deltas = [];
  for (const key of Object.keys(after)) {
    const b = Number.parseFloat(before[key]);
    const a = Number.parseFloat(after[key]);
    if (Number.isFinite(b) && Number.isFinite(a) && b !== 0) {
      deltas.push({ key, deltaPct: ((a - b) / b) * 100 });
    }
  }
  const regressions = deltas.filter(d => d.deltaPct > 10).sort((a, b) => b.deltaPct - a.deltaPct);
  const available = deltas.length > 0;
  return {
    available,
    features: {
      152: makeFeature(
        regressions.length ? 'warning' : 'ok',
        { window, regressions, deltas },
        regressions.length
          ? `${regressions.length} metrics regressed >10%`
          : 'No significant regressions in provided window',
        regressions.map(r => `Investigate change affecting ${r.key}`),
      ),
    },
  };
}

export async function workloadClassifier(deps = {}) {
  const signals = deps.signals ?? {};
  const workload = classifyWorkload(signals);
  const available = true;
  return {
    available,
    features: {
      153: makeFeature('ok', { workload, signals }, `Classified workload: ${workload.label}`, []),
    },
  };
}

export async function naturalLanguageExplainer(query, snapshot = {}) {
  const explained = explainSnapshotNaturalLanguage(query, snapshot);
  const available = true;
  return {
    available,
    features: {
      154: makeFeature('ok', explained, explained.summary, []),
      160: makeFeature(
        'ok',
        {
          executive: explained.hits
            .filter(h => h.status === 'error' || h.status === 'warning')
            .slice(0, 5)
            .map(h => h.narrative),
        },
        explained.hits.length
          ? `Executive summary: ${explained.hits.length} relevant findings`
          : 'System health summary: no critical narratives',
        [],
      ),
    },
  };
}

export async function changeImpactPredictor(change = {}, deps = {}) {
  const prediction = predictChangeImpact(change, deps.impactDb ?? {});
  const available = true;
  return {
    available,
    features: {
      155: makeFeature('info', prediction, prediction.narrative, []),
    },
  };
}

export async function hardwareLifecycleAdvisor(deps = {}) {
  const advice = adviseHardwareLifecycle(deps);
  const available = true;
  return {
    available,
    features: {
      156: makeFeature(
        advice.risks.length ? 'warning' : 'ok',
        advice,
        advice.narrative,
        advice.risks,
      ),
    },
  };
}

export async function containerBreakoutScanner(deps = {}) {
  const scan = scanContainerBreakout(deps);
  const available = true;
  return {
    available,
    features: {
      157: makeFeature(
        scan.level === 'warning' ? 'warning' : 'ok',
        scan,
        scan.narrative,
        scan.issues,
      ),
    },
  };
}

export async function collectCrossSubsystemIntelligence(deps = {}) {
  const snapshots = deps.snapshots ?? [];
  const merged = {};
  const parts = await Promise.all([
    systemRiskDashboard(deps),
    performanceRegressionInvestigator(deps.window ?? {}),
    workloadClassifier(deps),
    naturalLanguageExplainer(deps.query ?? '', { features: Object.assign({}, ...snapshots.map(s => s.features)) }),
    changeImpactPredictor(deps.change ?? {}, deps),
    hardwareLifecycleAdvisor(deps),
    containerBreakoutScanner(deps),
  ]);
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(merged, p.features);
  }
  return { available, features: merged, moduleKey: 'cross-subsystem' };
}