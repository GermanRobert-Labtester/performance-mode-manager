// Cross-subsystem synthesis — features 151–160.
// Pure + shared decls (async collectors live in cross-subsystem-intelligence.ts).

import { makeFeature, type FeatureMap } from './helpers.js';
import { scoreFeatureRisk } from './risk-score.js';

export interface DeepModuleSnapshot {
  readonly moduleKey?: string;
  readonly available?: boolean;
  readonly features?: FeatureMap;
}

export interface WorkloadSignals {
  readonly rtCount?: number;
  readonly ioHeavy?: number;
  readonly netSockets?: number;
  readonly memPsi?: string | null;
}

export interface ImpactPrior {
  readonly confidence?: number;
  readonly delta?: number | null;
  readonly description?: string;
}

export interface DeepCrossDependencies {
  readonly snapshots?: readonly DeepModuleSnapshot[];
  readonly window?: { readonly before?: Readonly<Record<string, unknown>>; readonly after?: Readonly<Record<string, unknown>> };
  readonly query?: unknown;
  readonly change?: { readonly key?: string; readonly param?: string };
  readonly impactDb?: Readonly<Record<string, ImpactPrior>>;
  readonly smart?: ReadonlyArray<{ readonly health?: string | null; readonly device?: string; readonly model?: string }>;
  readonly firmware?: ReadonlyArray<{ readonly upgradable?: boolean; readonly name?: string; readonly device?: string }>;
  readonly docker?: {
    readonly privileged?: readonly unknown[];
    readonly hostNetwork?: readonly unknown[];
    readonly hostPid?: readonly unknown[];
  };
  readonly signals?: WorkloadSignals;
}

export function classifyWorkload({ rtCount = 0, ioHeavy = 0, netSockets = 0, memPsi = null }: WorkloadSignals) {
  if (rtCount > 4) return { id: 'low-latency', label: 'Low-latency / audio-like' };
  if (ioHeavy > 8) return { id: 'io-bound', label: 'I/O bound' };
  if (netSockets > 500) return { id: 'network-bound', label: 'Network bound' };
  if (memPsi && /some=0\.(\d{2,})/.test(memPsi)) return { id: 'memory-pressure', label: 'Memory pressure' };
  return { id: 'general-desktop', label: 'General desktop' };
}

export function buildRiskScore(snapshots: readonly DeepModuleSnapshot[] = []) {
  return scoreFeatureRisk(snapshots, {
    error: 15,
    warning: 8,
    criticalThreshold: 60,
    warningThreshold: 30,
    maxDrivers: 12,
  });
}

export function explainSnapshotNaturalLanguage(
  query: unknown,
  snapshot: { readonly features?: FeatureMap } = {},
) {
  const q = String(query ?? '').toLowerCase();
  const hits: Array<{ readonly id: number; readonly status: string; readonly narrative: string }> = [];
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

export function predictChangeImpact(
  change: { readonly key?: string; readonly param?: string } = {},
  impactDb: Readonly<Record<string, ImpactPrior>> = {},
) {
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

export function adviseHardwareLifecycle(deps: DeepCrossDependencies = {}) {
  const smart = deps.smart ?? [];
  const fw = deps.firmware ?? [];
  const risks: string[] = [];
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

export function scanContainerBreakout(deps: DeepCrossDependencies = {}) {
  const docker = deps.docker ?? {};
  const issues: string[] = [];
  if (docker.privileged?.length) issues.push(`${docker.privileged.length} privileged containers`);
  if (docker.hostNetwork?.length) issues.push(`${docker.hostNetwork.length} host-network containers`);
  if (docker.hostPid?.length) issues.push(`${docker.hostPid.length} host-PID containers`);
  return {
    issues,
    level: issues.length ? 'warning' : 'ok',
    narrative: issues.length ? issues.join('; ') : 'No high-risk container flags in snapshot',
  };
}

export function rankRemediationQueue(snapshots: readonly DeepModuleSnapshot[] = []) {
  const queue: Array<{
    readonly featureId: number;
    readonly status: string;
    readonly narrative: string;
    readonly recommendations: readonly string[];
    readonly priority: number;
  }> = [];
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

export async function systemRiskDashboard(deps: DeepCrossDependencies = {}) {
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

export async function performanceRegressionInvestigator(
  window: { readonly before?: Readonly<Record<string, unknown>>; readonly after?: Readonly<Record<string, unknown>> } = {},
) {
  const before = window.before ?? {};
  const after = window.after ?? {};
  const deltas = [];
  for (const key of Object.keys(after)) {
    const b = Number.parseFloat(String(before[key] ?? ''));
    const a = Number.parseFloat(String(after[key] ?? ''));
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

export async function workloadClassifier(deps: DeepCrossDependencies = {}) {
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

export async function naturalLanguageExplainer(
  query: unknown,
  snapshot: { readonly features?: FeatureMap } = {},
) {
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

export async function changeImpactPredictor(
  change: { readonly key?: string; readonly param?: string } = {},
  deps: DeepCrossDependencies = {},
) {
  const prediction = predictChangeImpact(change, deps.impactDb ?? {});
  const available = true;
  return {
    available,
    features: {
      155: makeFeature('info', prediction, prediction.narrative, []),
    },
  };
}

export async function hardwareLifecycleAdvisor(deps: DeepCrossDependencies = {}) {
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

export async function containerBreakoutScanner(deps: DeepCrossDependencies = {}) {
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

export { collectCrossSubsystemIntelligence } from './cross-subsystem-pure-part2.js';
