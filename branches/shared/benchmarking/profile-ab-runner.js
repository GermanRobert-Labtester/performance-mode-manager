// Profile A/B runner — alternate profiles across repeated runs to reduce noise.

import { scoreConfidence } from './statistics.js';
import { compareBenchmarkSessions } from './verdict-engine.js';

export function buildAbSchedule(profiles = [], runsPerProfile = 2) {
  const schedule = [];
  const list = profiles.filter(Boolean);
  if (!list.length) return schedule;
  for (let round = 0; round < runsPerProfile; round += 1) {
    for (const profile of list) {
      schedule.push({ profile, round, index: schedule.length });
    }
  }
  return schedule;
}

export async function runProfileAbComparison({
  profiles = ['balanced', 'performance'],
  runsPerProfile = 2,
  runBenchmarkFn,
  switchProfileFn,
  settleMs = 1500,
  sleepFn = ms => new Promise(r => setTimeout(r, ms)),
} = {}) {
  if (typeof runBenchmarkFn !== 'function') {
    return { ok: false, error: 'runBenchmarkFn required' };
  }
  const schedule = buildAbSchedule(profiles, runsPerProfile);
  const byProfile = new Map();
  const runs = [];

  for (const step of schedule) {
    if (typeof switchProfileFn === 'function') {
      await switchProfileFn(step.profile).catch(() => {});
    }
    if (settleMs > 0) await sleepFn(settleMs);
    const bench = await runBenchmarkFn({ profile: step.profile, round: step.round });
    const score = bench?.compositeScore ?? bench?.score ?? null;
    const bucket = byProfile.get(step.profile) ?? [];
    if (Number.isFinite(score)) bucket.push(score);
    byProfile.set(step.profile, bucket);
    runs.push({ ...step, bench, score });
  }

  const profileStats = [...byProfile.entries()].map(([profile, scores]) => ({
    profile,
    scores,
    mean: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    count: scores.length,
  }));

  const sorted = [...profileStats].sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0));
  const best = sorted[0] ?? null;
  const second = sorted[1] ?? null;
  const confidence = (best && second)
    ? scoreConfidence(second.scores, best.scores)
    : null;
  const verdict = (best && second)
    ? compareBenchmarkSessions(
      { compositeScore: second.mean },
      { compositeScore: best.mean },
      { beforeSamples: second.scores, afterSamples: best.scores },
    )
    : { verdict: 'inconclusive', message: 'Need at least two profiles with scores.' };

  return {
    ok: true,
    profiles,
    runsPerProfile,
    schedule,
    runs,
    profileStats,
    winner: best?.profile ?? null,
    confidence,
    verdict,
  };
}