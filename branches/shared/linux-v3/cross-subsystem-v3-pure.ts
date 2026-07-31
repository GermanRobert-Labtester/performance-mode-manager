// Cross-subsystem v3 synthesis — features 195–204.
// Pure + shared decls (async collectors live in cross-subsystem-v3-intelligence.ts).

import { makeFeature } from './helpers.js';
import { detectDistro } from './distro-abstraction.js';
import type { CollectorResult } from './helpers.js';
import type { JsonDb } from '../storage/json-db.js';

export type UnknownRecord = Readonly<Record<string, unknown>>;
export type DistroInfo = Awaited<ReturnType<typeof detectDistro>>;

export interface CrossSubsystemDeps {
  readonly luks?: readonly unknown[];
  readonly fscrypt?: boolean;
  readonly swapEncrypted?: boolean | null;
  readonly storage?: {
    readonly luks?: readonly unknown[];
    readonly fscrypt?: boolean;
    readonly swapEncrypted?: boolean | null;
  };
  readonly docker?: { readonly containers?: readonly UnknownRecord[] };
  readonly containers?: readonly UnknownRecord[];
  readonly cgroup?: { readonly memory?: unknown } | string;
  readonly memoryLimitMb?: unknown;
  readonly network?: { readonly listeners?: readonly UnknownRecord[] };
  readonly listeners?: readonly UnknownRecord[];
  readonly nft?: unknown;
  readonly firewall?: unknown;
  readonly power?: {
    readonly raplWatts?: unknown;
    readonly onBattery?: boolean;
    readonly epp?: string | null;
  };
  readonly raplWatts?: unknown;
  readonly onBattery?: boolean;
  readonly epp?: string | null;
  readonly dev?: { readonly ccacheHitRate?: unknown; readonly toolchain?: readonly unknown[] };
  readonly ccacheHitRate?: unknown;
  readonly toolchain?: readonly unknown[];
  readonly psi?: { readonly memory?: unknown };
  readonly memPsi?: unknown;
  readonly thp?: unknown;
  readonly ksm?: unknown;
  readonly memory?: { readonly thp?: unknown; readonly ksm?: unknown };
  readonly distro?: DistroInfo;
  readonly selinux?: unknown;
  readonly mac?: { readonly selinux?: unknown };
  readonly cgroupVersion?: unknown;
  readonly signals?: readonly string[];
  readonly autoSignals?: readonly string[];
  readonly snapshots?: readonly CollectorResult[];
  readonly db?: JsonDb;
  readonly dbDir?: string;
}

export function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function finiteNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(number) ? number : null;
}

export function rowValue(row: UnknownRecord, ...keys: readonly string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined) return row[key];
  }
  return undefined;
}

export function synthesizeEncryptionPosture(deps: CrossSubsystemDeps = {}): CollectorResult {
  const luks = deps.luks ?? deps.storage?.luks ?? [];
  const fscrypt = deps.fscrypt ?? deps.storage?.fscrypt ?? false;
  const swapEncrypted = deps.swapEncrypted ?? deps.storage?.swapEncrypted ?? null;
  const gaps: string[] = [];
  if (!luks.length) gaps.push('No LUKS volumes reported');
  if (!fscrypt) gaps.push('fscrypt not enabled on home');
  if (swapEncrypted === false) gaps.push('Swap not encrypted');
  const score = luks.length ? (gaps.length ? 70 : 95) : 35;
  return {
    available: true,
    features: {
      195: makeFeature(
        score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'error',
        { luksCount: luks.length, fscrypt, swapEncrypted, gaps, score },
        gaps.length ? `Encryption gaps: ${gaps.join('; ')}` : 'Encryption posture looks healthy',
        gaps,
      ),
    },
  };
}

export function synthesizeContainerSizing(deps: CrossSubsystemDeps = {}): CollectorResult {
  const containers = deps.docker?.containers ?? deps.containers ?? [];
  const cgroupMem = typeof deps.cgroup === 'object' ? deps.cgroup.memory ?? deps.memoryLimitMb ?? null : deps.memoryLimitMb ?? null;
  const oversized = containers.filter(c => {
    const limit = finiteNumber(rowValue(c, 'memoryLimitMb', 'memLimit'));
    const usage = finiteNumber(rowValue(c, 'memoryUsageMb', 'memUsage'));
    return limit !== null && usage !== null && usage < limit * 0.25;
  });
  const undersized = containers.filter(c => {
    const limit = finiteNumber(rowValue(c, 'memoryLimitMb', 'memLimit'));
    const usage = finiteNumber(rowValue(c, 'memoryUsageMb', 'memUsage'));
    return limit !== null && usage !== null && usage > limit * 0.9;
  });
  const available = containers.length > 0 || cgroupMem != null;
  return {
    available,
    features: {
      196: makeFeature(
        undersized.length ? 'warning' : 'ok',
        { total: containers.length, oversized: oversized.length, undersized: undersized.length, cgroupMem },
        available
          ? `${containers.length} containers — ${undersized.length} near memory cap`
          : 'No container metrics in snapshot',
        undersized.map(c => `Raise memory limit for ${String(rowValue(c, 'name', 'id') ?? 'container')}`),
      ),
    },
  };
}

export function synthesizeNetworkSecurity(deps: CrossSubsystemDeps = {}): CollectorResult {
  const listeners = deps.network?.listeners ?? deps.listeners ?? [];
  const world = listeners.filter(listener => listener.bind === '0.0.0.0' || listener.bind === '::');
  const nft = deps.nft ?? deps.firewall ?? null;
  const score = world.length > 5 ? 45 : world.length > 0 ? 70 : 90;
  const available = listeners.length > 0 || nft != null;
  return {
    available,
    features: {
      197: makeFeature(
        score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'error',
        { listenerCount: listeners.length, worldListeners: world.length, nft },
        `${world.length} services listening on all interfaces`,
        world.slice(0, 3).map(listener => `Restrict ${String(rowValue(listener, 'port', 'service') ?? 'service')} binding`),
      ),
    },
  };
}

export function synthesizePowerBudget(deps: CrossSubsystemDeps = {}): CollectorResult {
  const rapl = finiteNumber(deps.power?.raplWatts ?? deps.raplWatts);
  const battery = deps.power?.onBattery ?? deps.onBattery ?? false;
  const perf = deps.power?.epp ?? deps.epp ?? null;
  const budget = rapl;
  const narrative = budget != null
    ? `Estimated package power ${budget}W (EPP=${perf ?? 'unknown'})`
    : 'Power budget unknown — collect RAPL/energy counters';
  const available = budget != null || perf != null || battery != null;
  return {
    available,
    features: {
      198: makeFeature(
        available ? 'info' : 'info',
        { budget, onBattery: battery, epp: perf },
        narrative,
        battery && perf === 'performance' ? ['Switch EPP to power on battery'] : [],
      ),
    },
  };
}

export {
  synthesizeDevHealth,
  synthesizeMemorySafety,
  synthesizeMigrationReadiness,
  matchIncidentPlaybooks,
  scoreCarbonEfficiency,
  analyzeTrends,
  deriveSignalsFromSnapshots,
  buildCrossSubsystemHealth,
  collectCrossSubsystemV3Intelligence,
} from './cross-subsystem-v3-pure-part2.js';
