// Application launch benchmark — cold and warm startup timing.

import { execFileAsync } from '../exec.js';
import type { CommandProbeExec } from '../exec.js';

/**
 * Kept as the name the benchmarking modules already use, but no longer a second
 * declaration of the same shape — it is the shared probe/exec seam from
 * `shared/exec.js`, so a change there cannot drift from this one.
 */
export type BenchmarkExec = CommandProbeExec;

export interface LaunchTimingInput {
  readonly startMs: number;
  readonly endMs: number;
  readonly code: string | number | null;
  readonly signal: string | null;
}

export interface AppLaunchMeasurement {
  readonly available: boolean;
  readonly elapsedMs: number | null;
  readonly score?: number | null;
  readonly reason?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly cold?: boolean;
  readonly exitCode?: string | number | null;
  readonly signal?: string | null;
  readonly success?: boolean;
  readonly stdoutBytes?: number;
  readonly error?: string;
}

export function parseLaunchTiming({ startMs, endMs, code, signal }: LaunchTimingInput) {
  const elapsedMs = endMs - startMs;
  return {
    elapsedMs,
    exitCode: code,
    signal,
    success: code === 0 || code === null,
  };
}

export async function measureAppLaunch(command: string, args: readonly string[] = [], {
  execFn = execFileAsync,
  cold = true,
  timeoutMs = 30_000,
  env = process.env,
}: {
  readonly execFn?: BenchmarkExec;
  readonly cold?: boolean;
  readonly timeoutMs?: number;
  readonly env?: NodeJS.ProcessEnv;
} = {}): Promise<AppLaunchMeasurement> {
  if (!command || typeof command !== 'string') {
    return { available: false, reason: 'missing_command', elapsedMs: null };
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
  } catch (error: unknown) {
    const endMs = performance.now();
    return {
      available: false,
      command,
      args,
      cold,
      ...parseLaunchTiming({
        startMs,
        endMs,
        code: errorProperty(error, 'code') ?? 1,
        signal: typeof errorProperty(error, 'signal') === 'string' ? String(errorProperty(error, 'signal')) : null,
      }),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runAppLaunchBench({
  command = 'true',
  args = [],
  execFn = execFileAsync,
  warmupRuns = 1,
}: {
  readonly command?: string;
  readonly args?: readonly string[];
  readonly execFn?: BenchmarkExec;
  readonly warmupRuns?: number;
} = {}) {
  const warmRuns: AppLaunchMeasurement[] = [];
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

function errorProperty(error: unknown, key: string): string | number | undefined {
  const value = typeof error === 'object' && error !== null ? Reflect.get(error, key) : undefined;
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}
