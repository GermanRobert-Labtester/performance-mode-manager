// Profile A/B runner — alternate profiles across repeated runs to reduce noise.

import { scoreConfidence } from './statistics.js';
import { compareBenchmarkSessions } from './verdict-engine.js';
import {
  buildProfileStats,
  executeAbSchedule,
} from './profile-ab-run.js';
import type { AbComparisonResult, AbScheduleStep } from './profile-ab-types.js';

export type {
  AbBenchmarkResult,
  AbComparisonResult,
  AbRunRecord,
  AbScheduleStep,
} from './profile-ab-types.js';

export function buildAbSchedule(profiles: readonly string[] = [], runsPerProfile = 2): AbScheduleStep[] {
  const schedule: AbScheduleStep[] = [];
  const list = profiles.filter(profile => profile.length > 0);
  if (!list.length) return schedule;
  for (let round = 0; round < runsPerProfile; round += 1) {
    for (const profile of list) {
      schedule.push({ profile, round, index: schedule.length });
    }
  }
  return schedule;
}

function finalizeAbResult(args: {
  profiles: readonly string[];
  runsPerProfile: number;
  schedule: readonly AbScheduleStep[];
  byProfile: Map<string, number[]>;
  runs: AbComparisonResult['runs'];
  switchFailures: Array<{ profile: string; error: string }>;
}): AbComparisonResult {
  const { profiles, runsPerProfile, schedule, byProfile, runs, switchFailures } = args;

  if (switchFailures.length > 0 && byProfile.size < 2) {
    return {
      ok: false,
      error: `Profile switch failed; A/B comparison aborted (${switchFailures.map(f => `${f.profile}: ${f.error}`).join('; ')})`,
      profiles,
      runsPerProfile,
      schedule,
      runs,
      switchFailures,
    };
  }

  const profileStats = buildProfileStats(byProfile);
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
    ...(switchFailures.length ? { switchFailures, partial: true } : {}),
  };
}

export async function runProfileAbComparison({
  profiles = ['balanced', 'performance'],
  runsPerProfile = 2,
  runBenchmarkFn,
  switchProfileFn,
  settleMs = 1500,
  sleepFn = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
}: {
  readonly profiles?: readonly string[];
  readonly runsPerProfile?: number;
  readonly runBenchmarkFn?: (context: { readonly profile: string; readonly round: number }) => import('./profile-ab-types.js').AbBenchmarkResult | Promise<import('./profile-ab-types.js').AbBenchmarkResult>;
  readonly switchProfileFn?: (profile: string) => unknown | Promise<unknown>;
  readonly settleMs?: number;
  readonly sleepFn?: (ms: number) => unknown | Promise<unknown>;
} = {}): Promise<AbComparisonResult> {
  if (typeof runBenchmarkFn !== 'function') {
    return { ok: false, error: 'runBenchmarkFn required' };
  }
  const schedule = buildAbSchedule(profiles, runsPerProfile);
  const { byProfile, runs, switchFailures } = await executeAbSchedule({
    schedule,
    runBenchmarkFn,
    switchProfileFn,
    settleMs,
    sleepFn,
  });
  return finalizeAbResult({ profiles, runsPerProfile, schedule, byProfile, runs, switchFailures });
}
