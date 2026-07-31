const SUITE_MODES = [
  'quick',
  'full',
  'verify',
  'cpu',
  'memory',
  'storage',
  'network',
  'compilation',
  'appLaunch',
  'thermalSoak',
] as const;

export type BenchmarkSuiteMode = (typeof SUITE_MODES)[number];
const SUITE_MODE_BY_NORMALIZED = new Map(
  SUITE_MODES.map((mode) => [mode.toLowerCase(), mode] as const),
);

import { isJsonObject } from '../safe-json.js';

export function asBenchmarkSuiteMode(value: unknown): BenchmarkSuiteMode | null {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SUITE_MODE_BY_NORMALIZED.get(mode) ?? null;
}

interface BenchmarkAppLaunch {
  readonly command: string;
  readonly args: readonly string[];
}

export interface BenchmarkSuiteOptions {
  readonly mode: BenchmarkSuiteMode;
  readonly label: string;
  readonly skipSlow: boolean;
  readonly remoteHosts?: readonly string[];
  readonly appLaunch?: BenchmarkAppLaunch;
}

export function asBenchmarkSuiteOptions(value: unknown): BenchmarkSuiteOptions | null {
  if (value == null) return { mode: 'quick', label: 'quick', skipSlow: false };
  if (!isJsonObject(value)) return null;
  const mode = asBenchmarkSuiteMode(value.mode ?? value.suite ?? 'quick') ?? 'quick';
  const label = typeof value.label === 'string' ? value.label.slice(0, 64) : mode;
  const skipSlow = value.skipSlow === true;
  const remoteHosts = Array.isArray(value.remoteHosts)
    ? value.remoteHosts.filter((host): host is string => typeof host === 'string').slice(0, 4)
    : undefined;
  const appLaunch = isJsonObject(value.appLaunch)
    ? {
        command: typeof value.appLaunch.command === 'string' ? value.appLaunch.command : 'true',
        args: Array.isArray(value.appLaunch.args)
          ? value.appLaunch.args.map(String).slice(0, 8)
          : [],
      }
    : undefined;
  return { mode, label, skipSlow, remoteHosts, appLaunch };
}

export interface ProfileAbOptions {
  readonly profiles: readonly string[];
  readonly runsPerProfile: number;
  readonly settleMs?: number;
}

export function asProfileAbOptions(value: unknown): ProfileAbOptions | null {
  if (value == null) return { profiles: ['balanced', 'performance'], runsPerProfile: 2 };
  if (!isJsonObject(value)) return null;
  const profiles = Array.isArray(value.profiles)
    ? value.profiles.filter((profile): profile is string => typeof profile === 'string').slice(0, 6)
    : ['balanced', 'performance'];
  const runsPerProfile = Number(value.runsPerProfile);
  return {
    profiles: profiles.length ? profiles : ['balanced', 'performance'],
    runsPerProfile: Number.isFinite(runsPerProfile) ? Math.max(1, Math.min(6, runsPerProfile)) : 2,
    settleMs: Number.isFinite(Number(value.settleMs)) ? Math.max(0, Number(value.settleMs)) : 1500,
  };
}
