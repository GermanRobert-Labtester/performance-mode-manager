// Benchmarking and verification IPC.

export function register(ipcMain, deps) {
  const {
    benchmarkService,
    tuning,
    asBenchmarkSuiteOptions,
    asProfileAbOptions,
    safeIpc,
    ipcError,
  } = deps;

  ipcMain.handle('benchmarkRunSuite', (_event, options) => safeIpc(async () => {
    const opts = asBenchmarkSuiteOptions(options);
    if (!opts) return ipcError('Invalid benchmark options');
    const { mode, label, skipSlow, remoteHosts, appLaunch } = opts;
    if (mode === 'quick') return benchmarkService.runQuickSuite(label);
    if (mode === 'verify') return benchmarkService.runVerificationSuite(label);
    if (mode === 'full') return benchmarkService.runFullSuite(label, { skipSlow, network: { remoteHosts }, appLaunch });
    const includeMap = {
      cpu: ['cpu', 'stressNg'],
      memory: ['memory'],
      storage: ['storage'],
      network: ['network'],
      compilation: ['compilation'],
      appLaunch: ['appLaunch'],
      thermalSoak: ['thermalSoak', 'cpu'],
    };
    const include = includeMap[mode] ?? ['cpu', 'memory', 'stressNg'];
    return benchmarkService.runFullSuite(label, { include, skipSlow: false, network: { remoteHosts }, appLaunch });
  }));

  ipcMain.handle('benchmarkRunProfileAb', (_event, options) => safeIpc(async () => {
    const opts = asProfileAbOptions(options);
    if (!opts) return ipcError('Invalid profile A/B options');
    return benchmarkService.runProfileAb({
      ...opts,
      switchProfileFn: async profileKey => {
        if (typeof tuning?.applyProfile === 'function') {
          await tuning.applyProfile(profileKey);
        }
      },
    });
  }));

  ipcMain.handle('benchmarkRunThermalSoak', (_event, options) => safeIpc(async () => {
    const soakMs = Number(options?.soakDurationMs);
    return benchmarkService.runThermalSoak({
      soakDurationMs: Number.isFinite(soakMs) ? Math.max(3000, Math.min(soakMs, 120_000)) : 12_000,
    });
  }));

  ipcMain.handle('benchmarkHistory', (_event, limit) => safeIpc(async () => {
    const n = Number(limit);
    const runs = await benchmarkService.loadHistory();
    return { runs: runs.slice(-(Number.isFinite(n) ? Math.max(1, n) : 20)) };
  }));

  ipcMain.handle('benchmarkCompare', (_event, payload) => safeIpc(async () => {
    if (!payload?.before || !payload?.after) return ipcError('before and after runs required');
    const compare = benchmarkService.suite?.interpretComparison
      ?? benchmarkService.suite?.compareRuns;
    if (!compare) return ipcError('Comparison unavailable');
    return compare(payload.before, payload.after, payload.metrics ?? {});
  }));
}