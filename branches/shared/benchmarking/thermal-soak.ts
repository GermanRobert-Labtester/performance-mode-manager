// Thermal-soak benchmark — sustained load then re-measure performance.

import { runCpuMicrobench } from './cpu-microbench.js';

export async function runSustainedCpuLoad({
  durationMs = 15_000,
  now = () => performance.now(),
}: { readonly durationMs?: number; readonly now?: () => number } = {}) {
  const deadline = now() + durationMs;
  let ops = 0;
  let x = 1;
  while (now() < deadline) {
    x = Math.sin(x) * Math.cos(x) + Math.sqrt(Math.abs(x) + 0.001);
    ops += 1;
  }
  return { durationMs, ops, sink: x };
}

/**
 * Run an initial quick benchmark, soak under load, then benchmark again.
 */
export async function runThermalSoak({
  soakDurationMs = 12_000,
  microbenchDurationMs = 300,
  loadFn = runSustainedCpuLoad,
  benchFn = runCpuMicrobench,
  sleepFn = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
  settleMs = 500,
}: {
  readonly soakDurationMs?: number;
  readonly microbenchDurationMs?: number;
  readonly loadFn?: typeof runSustainedCpuLoad;
  readonly benchFn?: typeof runCpuMicrobench;
  readonly sleepFn?: (ms: number) => unknown | Promise<unknown>;
  readonly settleMs?: number;
} = {}) {
  const initial = benchFn({ durationMs: microbenchDurationMs });
  const soak = await loadFn({ durationMs: soakDurationMs });
  if (settleMs > 0) await sleepFn(settleMs);
  const postSoak = benchFn({ durationMs: microbenchDurationMs });
  const initialScore = initial.compositeOpsPerSec ?? initial.score ?? null;
  const postScore = postSoak.compositeOpsPerSec ?? postSoak.score ?? null;
  const deltaPct = (initialScore && postScore)
    ? ((postScore - initialScore) / initialScore) * 100
    : null;
  const throttled = deltaPct != null && deltaPct <= -5;
  return {
    available: initial.available && postSoak.available,
    soakDurationMs,
    soak,
    initial,
    postSoak,
    initialScore,
    postScore,
    deltaPct,
    throttled,
    score: postScore,
    workload: 'thermal-soak',
    message: throttled
      ? 'Performance dropped after sustained load — possible thermal throttling.'
      : 'Post-soak performance within expected range.',
  };
}
