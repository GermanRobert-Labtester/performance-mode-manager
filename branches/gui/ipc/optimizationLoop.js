// Optimization loop IPC — Measure → Recommend → Preview → Apply → Verify → Rollback.

export function register(ipcMain, deps) {
  const {
    optimizationLoop,
    diagnosis,
    monitor,
    asOptimizationFix,
    asBisectWindow, asBisectVerdict,
    safeIpc,
    ipcError,
  } = deps;

  ipcMain.handle('optimizationLoopMeasure', () => safeIpc(async () => {
    const [processes, stats] = await Promise.all([
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
    ]);
    return optimizationLoop.measure({ processes, stats });
  }));

  ipcMain.handle('optimizationLoopRecommend', () => safeIpc(async () => {
    const [findings, processes, stats, measure] = await Promise.all([
      diagnosis.getFindings().catch(() => []),
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
      optimizationLoop.measure({ processes: [], stats: null }).catch(() => null),
    ]);
    return optimizationLoop.recommend({ findings, processes, stats, measure });
  }));

  ipcMain.handle('optimizationLoopPreview', (_event, fix) => safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    const [processes, stats] = await Promise.all([
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
    ]);
    const measure = await optimizationLoop.measure({ processes, stats }).catch(() => ({}));
    return optimizationLoop.preview(validFix, measure);
  }));

  ipcMain.handle('optimizationLoopApply', (_event, fix) => safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    return optimizationLoop.apply(validFix, { userConfirmed: true });
  }));

  ipcMain.handle('optimizationLoopVerify', (_event, sessionId) => safeIpc(async () => {
    const stats = await monitor.getSystemStats().catch(() => null);
    return optimizationLoop.verify({ sessionId: sessionId ?? null, afterStats: stats });
  }));

  ipcMain.handle('optimizationLoopRollback', () => safeIpc(async () => optimizationLoop.rollback()));

  ipcMain.handle('optimizationLoopFullCycle', (_event, fix) => safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    const [processes, stats, findings] = await Promise.all([
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
      diagnosis.getFindings().catch(() => []),
    ]);
    return optimizationLoop.runFullCycle(validFix, { processes, stats, findings });
  }));

  ipcMain.handle('optimizationLoopHistory', (_event, limit) => safeIpc(async () => {
    const n = Number(limit);
    return optimizationLoop.getHistory({ limit: Number.isFinite(n) ? n : 50 });
  }));

  ipcMain.handle('optimizationLoopRegression', () => safeIpc(async () => optimizationLoop.analyseRegression()));

  ipcMain.handle('optimizationLoopBisect', (_event, window) => safeIpc(async () => {
    const valid = asBisectWindow(window);
    if (!valid) return ipcError('Invalid bisect window');
    return optimizationLoop.buildBisectPlan(valid);
  }));

  ipcMain.handle('optimizationLoopBisectAdvance', (_event, payload, verdict) => safeIpc(async () => {
    const validVerdict = asBisectVerdict(verdict);
    if (!validVerdict) return ipcError('Invalid bisect verdict');
    if (validVerdict === 'build') {
      const valid = asBisectWindow(payload);
      if (!valid) return ipcError('Invalid bisect window');
      return optimizationLoop.buildBisectPlan(valid);
    }
    if (!payload || typeof payload !== 'object') return ipcError('Invalid bisect plan');
    return optimizationLoop.advanceBisect(payload, validVerdict);
  }));

  ipcMain.handle('optimizationLoopProviders', () => safeIpc(async () => {
    const measure = await optimizationLoop.measure().catch(() => ({}));
    return optimizationLoop.listProviders({ hardware: measure.hardware ?? {} });
  }));

  ipcMain.handle('optimizationLoopBootLab', () => safeIpc(async () => {
    const { execFileAsync } = await import('../../shared/exec.js');
    const [analyzeText, blameText] = await Promise.all([
      execFileAsync('systemd-analyze', [], { timeout: 8000 }).then(r => r.stdout).catch(() => ''),
      execFileAsync('systemd-analyze', ['blame'], { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }).then(r => r.stdout).catch(() => ''),
    ]);
    const measure = await optimizationLoop.measure().catch(() => ({}));
    return optimizationLoop.analyseBoot({
      analyzeText,
      blameText,
      baselineMs: measure.baseline?.bootTimeMs ?? null,
    });
  }));
}