import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleSetCgroupLimits(deps: Deps, payload: { pid?: unknown } | null | undefined) {
  const { configSnapshots, cgroupLimits, asPid, asCgroupLimits, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const pid = asPid(payload?.pid);
    const limits = asCgroupLimits(payload);
    if (pid == null || !limits) return ipcError('Invalid cgroup limits');
    await configSnapshots.captureStateLogged(`pre-cgroup:${pid}`);
    return cgroupLimits.applyProcessLimits(pid, limits);
  });
}

function handleRemoveCgroupLimits(deps: Deps, payload: { pid?: unknown } | null | undefined) {
  const { cgroupLimits, asPid, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const pid = asPid(payload?.pid);
    if (pid == null) return ipcError('Invalid pid');
    return cgroupLimits.removeProcessLimits(pid);
  });
}

function handleRollbackConfigSnapshot(deps: Deps, id: unknown) {
  const { configSnapshots, asSnapshotId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const snapshotId = asSnapshotId(id);
    if (!snapshotId) return ipcError('Invalid snapshot id');
    return configSnapshots.rollbackSnapshot(snapshotId);
  });
}

function handleGenerateHealthReport(deps: Deps) {
  const {
    monitor, tuning, diagnosis, systemIntelligence, governance, configSnapshots,
    buildHealthReportMarkdown, psiService, buildPsiReportSection, safeIpc,
  } = deps;
  return safeIpc(async () => {
    const [stats, extendedStats, findings, intelligence, governanceSnapshot, snapshots, profileKey, psiSnap] =
      await Promise.all([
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
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { governance, configSnapshots, benchmarkService, safeIpc } = deps;

  ipcMain.handle('getGovernanceSnapshot', () => safeIpc(() => governance.getGovernanceSnapshot()));
  ipcMain.handle('setCgroupLimits', (_event, payload) => handleSetCgroupLimits(deps, payload));
  ipcMain.handle('removeCgroupLimits', (_event, payload) => handleRemoveCgroupLimits(deps, payload));
  ipcMain.handle('listConfigSnapshots', () => safeIpc(() => configSnapshots.listSnapshots()));
  ipcMain.handle('rollbackConfigSnapshot', (_event, id) => handleRollbackConfigSnapshot(deps, id));
  ipcMain.handle('generateHealthReport', () => handleGenerateHealthReport(deps));
  ipcMain.handle('runBenchmark', () => safeIpc(() => benchmarkService.runQuickSuite('gui')));
};
