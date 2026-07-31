// Shared cross-subsystem health / signal helpers used by linux-v6 and linux-v7.

import { makeFeature, type FeatureMap, type RuntimeFeature } from './helpers.js';

export interface ModuleResult {
  readonly moduleKey: string;
  readonly available: boolean;
  readonly features: FeatureMap;
  readonly error?: string;
}

export interface SignalRow {
  readonly moduleKey: string;
  readonly id: number;
  readonly status: string;
  readonly narrative: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeRuntimeFeature(value: unknown): RuntimeFeature | null {
  if (!isRecord(value) || typeof value.status !== 'string') return null;
  return makeFeature(
    value.status,
    value.data,
    typeof value.narrative === 'string' ? value.narrative : '',
    value.recommendations,
  );
}

export function featureEntries(value: unknown): Array<[string, RuntimeFeature]> {
  if (!isRecord(value)) return [];
  const entries: Array<[string, RuntimeFeature]> = [];
  for (const [id, candidate] of Object.entries(value)) {
    const feature = normalizeRuntimeFeature(candidate);
    if (feature) entries.push([id, feature]);
  }
  return entries;
}

export function aggregateHealth(features: unknown = {}): {
  readonly score: number;
  readonly level: 'unknown' | 'ok' | 'warning' | 'critical';
  readonly counts: Record<string, number>;
} {
  const statuses = featureEntries(features).map(([, feature]) => feature.status);
  if (!statuses.length) return { score: 0, level: 'unknown', counts: {} };
  const counts = statuses.reduce<Record<string, number>>((acc, s) => {
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const weights: Readonly<Record<string, number>> = { ok: 100, info: 88, warning: 55, error: 15, unavailable: 40 };
  const total = statuses.reduce((sum, s) => sum + (weights[s] ?? 50), 0);
  const score = Math.round(total / statuses.length);
  const level = score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'critical';
  return { score, level, counts };
}

export function deriveSignalsFromSnapshots(moduleResults: readonly ModuleResult[] = []): SignalRow[] {
  const signals: SignalRow[] = [];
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

export function explainQuery(
  query: unknown = '',
  features: unknown = {},
  emptyLabel = 'No matching narratives for query.',
  maxHits = 20,
) {
  const tokens = String(query).toLowerCase().split(/\s+/).filter(t => t.length > 2);
  if (!tokens.length) return { summary: 'Empty query', hits: [] as Array<{ readonly id: number; readonly status: string; readonly narrative: string }> };
  const hits: Array<{ readonly id: number; readonly status: string; readonly narrative: string }> = [];
  for (const [id, feat] of featureEntries(features)) {
    const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
    if (tokens.some(t => blob.includes(t))) {
      hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
    }
  }
  return {
    summary: hits.length
      ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
      : emptyLabel,
    hits: hits.slice(0, maxHits),
  };
}

export function synthesizeModulePosture(
  snapshots: readonly ModuleResult[],
  moduleKeys: readonly string[],
  dataKeys: readonly string[],
  calmNarrative: string,
  warningLabel: string,
) {
  const mods = moduleKeys.map(k => snapshots.find(s => s.moduleKey === k));
  const warnings: string[] = [];
  for (const mod of mods) {
    for (const feat of Object.values(mod?.features ?? {})) {
      if (feat.status === 'warning' || feat.status === 'error') warnings.push(feat.narrative);
    }
  }
  const data: Record<string, unknown> = { warnings: warnings.slice(0, 8) };
  moduleKeys.forEach((k, i) => {
    data[dataKeys[i] ?? k] = mods[i]?.available;
  });
  return makeFeature(
    warnings.length ? 'warning' : 'ok',
    data,
    warnings.length ? `${warningLabel}: ${warnings.length} signal(s)` : calmNarrative,
    warnings.slice(0, 3),
  );
}

export function synthesizeAvailabilityPosture(
  snapshots: readonly ModuleResult[],
  moduleKeys: readonly string[],
  dataKeys: readonly string[],
  narrative: string,
) {
  const data: Record<string, unknown> = {};
  moduleKeys.forEach((k, i) => {
    data[dataKeys[i] ?? k] = snapshots.find(s => s.moduleKey === k)?.available;
  });
  return makeFeature('info', data, narrative, []);
}

export function buildCrossAggregate(args: {
  readonly snapshots: readonly ModuleResult[];
  readonly signals: readonly SignalRow[];
  readonly health: ReturnType<typeof aggregateHealth>;
  readonly query?: unknown;
  readonly emptyExplainLabel: string;
  readonly extra: Record<string, unknown>;
  readonly maxSignals?: number;
  readonly maxTopSignals?: number;
  readonly maxExplainHits?: number;
  readonly includeModules?: boolean;
}) {
  const maxSignals = args.maxSignals ?? 60;
  const maxTopSignals = args.maxTopSignals ?? 15;
  const allFeatures: FeatureMap = {};
  for (const mod of args.snapshots) Object.assign(allFeatures, mod.features ?? {});
  return {
    available: true as const,
    features: {} as FeatureMap,
    health: args.health,
    signals: args.signals.slice(0, maxSignals),
    ...args.extra,
    explain: args.query
      ? explainQuery(args.query, allFeatures, args.emptyExplainLabel, args.maxExplainHits ?? 20)
      : null,
    aggregate: {
      health: args.health,
      warningCount: args.signals.filter(s => s.status === 'warning').length,
      errorCount: args.signals.filter(s => s.status === 'error').length,
      topSignals: args.signals.slice(0, maxTopSignals),
      ...(args.includeModules === false ? {} : { modules: args.snapshots.map(s => s.moduleKey) }),
    },
  };
}

export function finalizeCrossCollect(args: {
  readonly snapshots: readonly ModuleResult[];
  readonly query?: unknown;
  readonly emptyExplainLabel: string;
  readonly extra: Record<string, unknown>;
  readonly maxSignals?: number;
  readonly maxTopSignals?: number;
  readonly maxExplainHits?: number;
  readonly includeModules?: boolean;
}) {
  const signals = deriveSignalsFromSnapshots(args.snapshots);
  const allFeatures: FeatureMap = {};
  for (const mod of args.snapshots) Object.assign(allFeatures, mod.features ?? {});
  const health = aggregateHealth(allFeatures);
  return buildCrossAggregate({
    snapshots: args.snapshots,
    signals,
    health,
    query: args.query,
    emptyExplainLabel: args.emptyExplainLabel,
    extra: args.extra,
    maxSignals: args.maxSignals,
    maxTopSignals: args.maxTopSignals,
    maxExplainHits: args.maxExplainHits,
    includeModules: args.includeModules,
  });
}
