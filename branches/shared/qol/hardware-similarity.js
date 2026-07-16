// Hardware fingerprint similarity against community optimisation DB.

import {
  buildHardwareFingerprint,
  predictImpact,
  COMMUNITY_SEED,
} from '../codex/impact-database.js';

export function similarityScore(local, remote) {
  let score = 0;
  if (local.cpuFamily && remote.cpuFamily && local.cpuFamily === remote.cpuFamily) score += 40;
  if (local.cores && remote.cores && Math.abs(local.cores - remote.cores) <= 2) score += 20;
  if (local.ramGb && remote.ramGb && Math.abs(local.ramGb - remote.ramGb) <= 4) score += 20;
  if (local.storage && remote.storage && local.storage === remote.storage) score += 20;
  return Math.min(100, score);
}

export function findSimilarUsers(fingerprint, pool = COMMUNITY_SEED, { threshold = 90 } = {}) {
  const matches = [];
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

export function suggestCommunityOptimisations(fingerprint, db = { entries: [] }) {
  const similar = findSimilarUsers(fingerprint);
  const suggestions = [];
  const opts = ['balanced-profile', 'zram-vm-tuning', 'io-scheduler-mq-deadline'];
  // predictImpact expects a db-shaped object { entries: [] }, never a bare array
  const localDb = Array.isArray(db) ? { entries: db } : (db?.entries ? db : { entries: [] });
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
  return { similar, suggestions: top, fingerprint: fingerprint ?? buildHardwareFingerprint() };
}

export default { similarityScore, findSimilarUsers, suggestCommunityOptimisations };