// Cross-subsystem v3 synthesis — part 3 (signals, health, orchestrator).
import { aggregateHealth, scorerFromFeatures, mergeScores } from './health-score-aggregator.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  recordValue,
  synthesizeEncryptionPosture,
  synthesizeContainerSizing,
  synthesizeNetworkSecurity,
  synthesizePowerBudget,
  type CrossSubsystemDeps,
} from './cross-subsystem-v3-pure.js';
import {
  synthesizeDevHealth,
  synthesizeMemorySafety,
  synthesizeMigrationReadiness,
  matchIncidentPlaybooks,
  scoreCarbonEfficiency,
  analyzeTrends,
} from './cross-subsystem-v3-pure-part2.js';

function signalsFromFeature(feat: { readonly status?: string; readonly narrative?: string }): string[] {
  const out: string[] = [];
  if (feat.status === 'error') out.push('error');
  if (feat.status === 'warning') out.push('warning');
  const narrative = feat.narrative ?? '';
  if (/oom|memory pressure/i.test(narrative)) out.push('memory-pressure');
  if (/thermal|throttle/i.test(narrative)) out.push('thermal');
  if (/network|firewall/i.test(narrative)) out.push('network');
  return out;
}

export function deriveSignalsFromSnapshots(snapshots: readonly CollectorResult[] = []): string[] {
  const signals: string[] = [];
  for (const snap of snapshots) {
    for (const feat of Object.values(snap.features ?? {})) {
      signals.push(...signalsFromFeature(feat));
    }
  }
  return signals;
}

export function buildCrossSubsystemHealth(snapshots: readonly CollectorResult[] = []) {
  const scores = snapshots.map(s => scorerFromFeatures(s.features ?? {}));
  return mergeScores(...scores);
}

export async function collectCrossSubsystemV3Intelligence(
  deps: CrossSubsystemDeps = {},
): Promise<CollectorResult & {
  readonly moduleKey: 'cross-subsystem-v3';
  readonly health: ReturnType<typeof buildCrossSubsystemHealth>;
  readonly aggregate: ReturnType<typeof aggregateHealth>;
  readonly signals: readonly string[];
}> {
  const snapshots = deps.snapshots ?? [];
  const signals = deriveSignalsFromSnapshots(snapshots);
  const featMap: FeatureMap = Object.assign({}, ...snapshots.map(s => s.features ?? {}));

  const thpData = recordValue(featMap[186]?.data);
  const ksmData = recordValue(featMap[185]?.data);
  const psiData = recordValue(featMap[192]?.data);
  const psiMemory = recordValue(psiData.memory);
  const thpFeat = thpData.enabled;
  const ksmFeat = ksmData.run === '1';
  const psiFeat = psiMemory.some ?? psiData.memory;

  const parts: CollectorResult[] = [
    synthesizeEncryptionPosture(deps),
    synthesizeContainerSizing(deps),
    synthesizeNetworkSecurity(deps),
    synthesizePowerBudget(deps),
    synthesizeDevHealth(deps),
    synthesizeMemorySafety({
      ...deps,
      thp: deps.thp ?? thpFeat,
      ksm: deps.ksm ?? ksmFeat,
      psi: deps.psi ?? { memory: psiFeat },
    }),
    await synthesizeMigrationReadiness(deps),
    matchIncidentPlaybooks({ ...deps, snapshots, signals }),
    scoreCarbonEfficiency(deps),
    await analyzeTrends(deps),
  ];

  const features: FeatureMap = {};
  let available = false;
  for (const part of parts) {
    if (part?.available) available = true;
    Object.assign(features, part.features ?? {});
  }

  const health = buildCrossSubsystemHealth([{ available, features }, ...snapshots]);
  const aggregate = aggregateHealth(
    Object.entries(features).map(([id, feat]) => ({
      id,
      status: feat.status,
      label: feat.narrative,
    })),
  );

  return {
    available: available || snapshots.length > 0,
    features,
    moduleKey: 'cross-subsystem-v3',
    health,
    aggregate,
    signals,
  };
}
