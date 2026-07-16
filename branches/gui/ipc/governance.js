export function register(ipcMain, deps) {
  const {
    monitor, tuning, diagnosis, systemIntelligence, governance, configSnapshots,
    cgroupLimits, benchmarkService, buildHealthReportMarkdown, psiService,
    buildPsiReportSection, asPid, asCgroupLimits, asSnapshotId, safeIpc, ipcError
  } = deps;

  ipcMain.handle('getGovernanceSnapshot', () => safeIpc(() => governance.getGovernanceSnapshot()));

  ipcMain.handle('setCgroupLimits', (_event, payload) => safeIpc(async () => {
    const pid = asPid(payload?.pid);
    const limits = asCgroupLimits(payload);
    if (pid == null || !limits) return ipcError('Invalid cgroup limits');
    await configSnapshots.captureState(`pre-cgroup:${pid}`).catch(() => {});
    return cgroupLimits.applyProcessLimits(pid, limits);
  }));

  ipcMain.handle('removeCgroupLimits', (_event, payload) => safeIpc(async () => {
    const pid = asPid(payload?.pid);
    if (pid == null) return ipcError('Invalid pid');
    return cgroupLimits.removeProcessLimits(pid);
  }));

  ipcMain.handle('listConfigSnapshots', () => safeIpc(() => configSnapshots.listSnapshots()));

  ipcMain.handle('rollbackConfigSnapshot', (_event, id) => safeIpc(async () => {
    const snapshotId = asSnapshotId(id);
    if (!snapshotId) return ipcError('Invalid snapshot id');
    return configSnapshots.rollbackSnapshot(snapshotId);
  }));

  ipcMain.handle('generateHealthReport', () => safeIpc(async () => {
    const [stats, extendedStats, findings, intelligence, governanceSnapshot, snapshots, profileKey, psiSnap] = await Promise.all([
      monitor.getSystemStats(),
      monitor.getExtendedStats(),
      diagnosis.getFindings(),
      systemIntelligence.getSystemIntelligence({ recordSnapshot: false }),
      governance.getGovernanceSnapshot(),
      configSnapshots.listSnapshots(),
      Promise.resolve(tuning.getCurrentProfileKey()),
      psiService.getPsiSnapshot({ recordHistory: false }),
    ]);
    const psiSection = buildPsiReportSection({
      system: psiSnap?.system,
      history: psiSnap?.history ?? [],
      baseline: psiSnap?.baseline,
      anomalies: psiSnap?.anomalies ?? [],
    });
    const markdown = buildHealthReportMarkdown({
      stats,
      extendedStats,
      findings,
      intelligence,
      governance: governanceSnapshot,
      snapshots,
      profileKey,
      psiSection,
    });
    return { markdown, generatedAt: Date.now() };
  }));

  ipcMain.handle('runBenchmark', () => safeIpc(() => benchmarkService.runQuickSuite('gui')));
}
