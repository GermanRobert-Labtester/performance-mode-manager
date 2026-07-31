// Profile A/B schedule execution helpers.

import type { AbBenchmarkResult, AbRunRecord, AbScheduleStep } from './profile-ab-types.js';

export async function trySwitchProfile(
  profile: string,
  switchProfileFn?: (profile: string) => unknown | Promise<unknown>,
): Promise<{ ok: boolean; error?: string }> {
  if (typeof switchProfileFn !== 'function') return { ok: true };
  try {
    const switched = await Promise.resolve(switchProfileFn(profile));
    const failed =
      switched
      && typeof switched === 'object'
      && 'success' in switched
      && (switched as { success?: unknown }).success === false;
    if (failed) {
      return {
        ok: false,
        error: String((switched as { error?: unknown }).error ?? 'profile switch failed'),
      };
    }
    return { ok: true };
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function executeAbSchedule(args: {
  schedule: readonly AbScheduleStep[];
  runBenchmarkFn: (context: { readonly profile: string; readonly round: number }) => AbBenchmarkResult | Promise<AbBenchmarkResult>;
  switchProfileFn?: (profile: string) => unknown | Promise<unknown>;
  settleMs: number;
  sleepFn: (ms: number) => unknown | Promise<unknown>;
}): Promise<{
  byProfile: Map<string, number[]>;
  runs: AbRunRecord[];
  switchFailures: Array<{ profile: string; error: string }>;
}> {
  const { schedule, runBenchmarkFn, switchProfileFn, settleMs, sleepFn } = args;
  const byProfile = new Map<string, number[]>();
  const runs: AbRunRecord[] = [];
  const switchFailures: Array<{ profile: string; error: string }> = [];

  for (const step of schedule) {
    const switched = await trySwitchProfile(step.profile, switchProfileFn);
    if (!switched.ok) {
      switchFailures.push({ profile: step.profile, error: switched.error ?? 'switch failed' });
      runs.push({ ...step, bench: null, score: null, switchOk: false, switchError: switched.error });
      continue;
    }
    if (settleMs > 0) await sleepFn(settleMs);
    const bench = await runBenchmarkFn({ profile: step.profile, round: step.round });
    const score = bench?.compositeScore ?? bench?.score ?? null;
    const bucket = byProfile.get(step.profile) ?? [];
    if (typeof score === 'number' && Number.isFinite(score)) bucket.push(score);
    byProfile.set(step.profile, bucket);
    runs.push({ ...step, bench, score, switchOk: true });
  }

  return { byProfile, runs, switchFailures };
}

export function buildProfileStats(byProfile: Map<string, number[]>) {
  return [...byProfile.entries()].map(([profile, scores]) => ({
    profile,
    scores,
    mean: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    count: scores.length,
  }));
}
