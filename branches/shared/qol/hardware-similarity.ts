// Typed hardware fingerprint similarity against community optimisation DB.

import {
  buildHardwareFingerprint,
  predictImpact,
  COMMUNITY_SEED,
  type CommunitySeedEntry,
  type HardwareFingerprint,
  type ImpactDb,
  type ImpactEntry,
} from '../codex/impact-database.js';

export function similarityScore(local: HardwareFingerprint, remote: HardwareFingerprint): number {
  let score = 0;
  if (local.cpuFamily && remote.cpuFamily && local.cpuFamily === remote.cpuFamily) score += 40;
  if (local.cores && remote.cores && Math.abs(local.cores - remote.cores) <= 2) score += 20;
  if (local.ramGb && remote.ramGb && Math.abs(local.ramGb - remote.ramGb) <= 4) score += 20;
  if (local.storage && remote.storage && local.storage === remote.storage) score += 20;
  return Math.min(100, score);
}

export interface SimilarCommunityUser extends CommunitySeedEntry {
  readonly similarity: number;
}

export function findSimilarUsers(
  fingerprint: HardwareFingerprint,
  pool: readonly CommunitySeedEntry[] = COMMUNITY_SEED,
  { threshold = 90 }: { readonly threshold?: number } = {},
) {
  const matches: SimilarCommunityUser[] = [];
  for (const row of pool) {
    const hw = {
      cpuFamily: row.cpuFamily,
      cores: row.cores ?? fingerprint.cores,
      ramGb: row.ramGb ?? fingerprint.ramGb,
      storage: row.storage,
    };
    const score = similarityScore(fingerprint, hw);
    if (score >= threshold) matches.push({ ...row, similarity: score });
  }
  // Relaxed pass: same CPU family alone is still useful signal for suggestions
  if (!matches.length) {
    for (const row of pool) {
      if (fingerprint.cpuFamily && row.cpuFamily === fingerprint.cpuFamily) {
        matches.push({ ...row, similarity: similarityScore(fingerprint, {
          cpuFamily: row.cpuFamily,
          cores: row.cores ?? fingerprint.cores,
          ramGb: row.ramGb ?? fingerprint.ramGb,
          storage: row.storage,
        }) });
      }
    }
  }
  const matchCount = matches.reduce((s, m) => s + (m.sampleCount ?? 1), 0);
  return {
    fingerprint,
    matchCount,
    highSimilarityUsers: matchCount,
    threshold,
    matches,
    summary: matchCount
      ? `Your system matches ${matchCount} Codex users with ≥${Math.min(...matches.map(m => m.similarity), threshold)}% hardware similarity.`
      : 'No high-similarity community matches yet.',
  };
}

export function suggestCommunityOptimisations(
  fingerprint: HardwareFingerprint = buildHardwareFingerprint(),
  db: ImpactDb | readonly ImpactEntry[] = { entries: [] },
) {
  const similar = findSimilarUsers(fingerprint);
  const suggestions: Array<{
    optimisationId: string;
    sampleCount: number;
    bootTimeDeltaPct: number | null | undefined;
    message: string;
  }> = [];
  const opts = ['balanced-profile', 'zram-vm-tuning', 'io-scheduler-mq-deadline'];
  // predictImpact expects a db-shaped object { entries: [] }, never a bare array
  const localDb: ImpactDb = isImpactEntryArray(db) ? { entries: db } : db;
  for (const id of opts) {
    const pred = predictImpact(localDb, { optimisationId: id, hardware: fingerprint });
    if (!pred.available) continue;
    suggestions.push({
      optimisationId: id,
      sampleCount: pred.sampleCount,
      bootTimeDeltaPct: pred.bootTimeDeltaPct,
      message: `Users with similar hardware saw ~${Math.abs(pred.bootTimeDeltaPct ?? 0).toFixed(1)}% boot time change with ${id}`,
    });
  }
  const top = suggestions.sort((a, b) => Math.abs(b.bootTimeDeltaPct ?? 0) - Math.abs(a.bootTimeDeltaPct ?? 0)).slice(0, 3);
  return { similar, suggestions: top, fingerprint };
}

export default { similarityScore, findSimilarUsers, suggestCommunityOptimisations };

function isImpactEntryArray(value: ImpactDb | readonly ImpactEntry[]): value is readonly ImpactEntry[] {
  return Array.isArray(value);
}
