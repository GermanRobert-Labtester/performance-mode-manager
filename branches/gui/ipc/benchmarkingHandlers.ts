import type { MainProcessDependencies } from '../main.js';
import type { SuiteKey } from '../../shared/benchmarking/benchmark-suite-service.js';

type Deps = MainProcessDependencies;

export interface ResolvedBenchmarkProfile {
  readonly key: string;
  readonly profile: object;
}

export function resolveBenchmarkProfiles(
  submittedProfiles: readonly string[],
  catalog: object,
  normalizeKey: (value: unknown) => string | null,
): ResolvedBenchmarkProfile[] | null {
  const resolved: ResolvedBenchmarkProfile[] = [];
  for (const submitted of submittedProfiles) {
    const key = normalizeKey(submitted);
    const profile = key ? Reflect.get(catalog, key) : null;
    if (!key || key === 'custom' || typeof profile !== 'object' || profile === null) return null;
    resolved.push({ key, profile });
  }
  return resolved;
}

const INCLUDE_MAP: Readonly<Partial<Record<string, readonly SuiteKey[]>>> = {
  cpu: ['cpu', 'stressNg'],
  memory: ['memory'],
  storage: ['storage'],
  network: ['network'],
  compilation: ['compilation'],
  appLaunch: ['appLaunch'],
  thermalSoak: ['thermalSoak', 'cpu'],
};

export function handleBenchmarkRunSuite(deps: Deps, options: unknown) {
  const { benchmarkService, asBenchmarkSuiteOptions, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const opts = asBenchmarkSuiteOptions(options);
    if (!opts) return ipcError('Invalid benchmark options');
    const { mode, label, skipSlow, remoteHosts, appLaunch } = opts;
    if (mode === 'quick') return benchmarkService.runQuickSuite(label);
    if (mode === 'verify') return benchmarkService.runVerificationSuite(label);
    if (mode === 'full') {
      return benchmarkService.runFullSuite(label, { skipSlow, network: { remoteHosts }, appLaunch });
    }
    const include = INCLUDE_MAP[mode] ?? ['cpu', 'memory', 'stressNg'];
    return benchmarkService.runFullSuite(label, {
      include, skipSlow: false, network: { remoteHosts }, appLaunch,
    });
  });
}

export function handleBenchmarkRunProfileAb(deps: Deps, options: unknown) {
  const {
    benchmarkService, tuning, PROFILES, asProfileKey, asProfileAbOptions, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const opts = asProfileAbOptions(options);
    if (!opts) return ipcError('Invalid profile A/B options');
    const resolvedProfiles = resolveBenchmarkProfiles(opts.profiles, PROFILES, asProfileKey);
    if (!resolvedProfiles) return ipcError('Invalid profile in A/B options');
    const profiles = resolvedProfiles.map(({ key }) => key);
    const profileByKey = new Map(resolvedProfiles.map(({ key, profile }) => [key, profile]));
    return benchmarkService.runProfileAb({
      ...opts,
      profiles,
      switchProfileFn: async (profileKey: string) => {
        const profile = profileByKey.get(profileKey);
        if (!profile) return;
        await tuning.applyProfile(profile, profileKey);
      },
    });
  });
}

export function handleBenchmarkRunThermalSoak(deps: Deps, options: { soakDurationMs?: unknown } | null | undefined) {
  const { benchmarkService, safeIpc } = deps;
  return safeIpc(async () => {
    const soakMs = Number(options?.soakDurationMs);
    return benchmarkService.runThermalSoak({
      soakDurationMs: Number.isFinite(soakMs) ? Math.max(3000, Math.min(soakMs, 120_000)) : 12_000,
    });
  });
}

export function handleBenchmarkHistory(deps: Deps, limit: unknown) {
  const { benchmarkService, safeIpc } = deps;
  return safeIpc(async () => {
    const n = Number(limit);
    const runs = await benchmarkService.loadHistory();
    return { runs: runs.slice(-(Number.isFinite(n) ? Math.max(1, n) : 20)) };
  });
}

export function handleBenchmarkCompare(
  deps: Deps,
  payload: { before?: unknown; after?: unknown; metrics?: unknown } | null | undefined,
) {
  const { benchmarkService, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    if (!payload?.before || !payload?.after) return ipcError('before and after runs required');
    const compare = benchmarkService.suite?.interpretComparison
      ?? benchmarkService.suite?.compareRuns;
    if (!compare) return ipcError('Comparison unavailable');
    return compare(payload.before, payload.after, payload.metrics ?? {});
  });
}
