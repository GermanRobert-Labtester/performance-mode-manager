// Application launch benchmark — cold and warm startup timing.

import { execFileAsync } from '../exec.js';

export function parseLaunchTiming({ startMs, endMs, code, signal }) {
  const elapsedMs = endMs - startMs;
  return {
    elapsedMs,
    exitCode: code,
    signal,
    success: code === 0 || code === null,
  };
}

export async function measureAppLaunch(command, args = [], {
  execFn = execFileAsync,
  cold = true,
  timeoutMs = 30_000,
  env = process.env,
} = {}) {
  if (!command || typeof command !== 'string') {
    return { available: false, reason: 'missing_command' };
  }
  const launchEnv = cold
    ? { ...env, PMM_COLD_LAUNCH: '1' }
    : env;
  const startMs = performance.now();
  try {
    const result = await execFn(command, args, {
      timeout: timeoutMs,
      env: launchEnv,
      maxBuffer: 512 * 1024,
    });
    const endMs = performance.now();
    return {
      available: true,
      command,
      args,
      cold,
      ...parseLaunchTiming({ startMs, endMs, code: 0, signal: null }),
      stdoutBytes: result.stdout?.length ?? 0,
      score: (endMs - startMs) > 0 ? 1000 / (endMs - startMs) : null,
    };
  } catch (error) {
    const endMs = performance.now();
    return {
      available: false,
      command,
      args,
      cold,
      ...parseLaunchTiming({
        startMs,
        endMs,
        code: error?.code ?? 1,
        signal: error?.signal ?? null,
      }),
      error: error?.message ?? String(error),
    };
  }
}

export async function runAppLaunchBench({
  command = 'true',
  args = [],
  execFn = execFileAsync,
  warmupRuns = 1,
} = {}) {
  const warmRuns = [];
  for (let i = 0; i < warmupRuns; i += 1) {
    warmRuns.push(await measureAppLaunch(command, args, { execFn, cold: false }));
  }
  const cold = await measureAppLaunch(command, args, { execFn, cold: true });
  const warm = warmRuns[warmRuns.length - 1] ?? await measureAppLaunch(command, args, { execFn, cold: false });
  return {
    available: cold.available || warm.available,
    command,
    args,
    cold,
    warm,
    coldMs: cold.elapsedMs ?? null,
    warmMs: warm.elapsedMs ?? null,
    speedup: (cold.elapsedMs && warm.elapsedMs) ? cold.elapsedMs / warm.elapsedMs : null,
    score: warm.elapsedMs != null ? 1000 / warm.elapsedMs : null,
    workload: 'app-launch',
  };
}