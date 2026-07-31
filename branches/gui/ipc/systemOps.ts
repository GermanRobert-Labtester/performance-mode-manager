import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleGetServiceSecurityDetail(deps: Deps, unit: unknown) {
  const { systemdAdmin, asSystemdUnit, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const name = asSystemdUnit(unit);
    if (!name) return ipcError('Invalid systemd unit');
    return systemdAdmin.getServiceSecurityDetail(name);
  });
}

function handleApplyHardeningOverride(deps: Deps, unit: unknown) {
  const {
    sensitiveAuth, configSnapshots, systemdHardening, asSystemdUnit, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const name = asSystemdUnit(unit);
    if (!name) return ipcError('Invalid systemd unit');
    await configSnapshots.captureStateLogged(`pre-hardening:${name}`);
    return systemdHardening.applyOverride(name, sensitiveAuth);
  });
}

function handleMigrateCronEntry(deps: Deps, entryId: unknown) {
  const { sensitiveAuth, cronMigration, asCronEntryId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asCronEntryId(entryId);
    if (!id) return ipcError('Invalid cron entry id');
    return cronMigration.applyMigration(id, sensitiveAuth);
  });
}

function handleCommitEtcConfigSnapshot(deps: Deps, label: unknown) {
  const { sensitiveAuth, etcConfig, safeIpc } = deps;
  return safeIpc(async () => {
    const safeLabel = typeof label === 'string' && label.length <= 64 && /^[\w.-]+$/.test(label)
      ? label
      : 'manual';
    return etcConfig.commitEtcSnapshot(safeLabel, sensitiveAuth);
  });
}

function handleApplyDracutOptimizedConf(deps: Deps) {
  const { sensitiveAuth, configSnapshots, dracutTuning, safeIpc } = deps;
  return safeIpc(async () => {
    await configSnapshots.captureStateLogged('pre-dracut-optimized');
    return dracutTuning.applyOptimizedConf(sensitiveAuth);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { sensitiveAuth, systemOps, dracutTuning, safeIpc } = deps;

  ipcMain.handle('getSystemOpsSnapshot', () => safeIpc(() => systemOps.getSystemOpsSnapshot()));
  ipcMain.handle('getServiceSecurityDetail', (_event, unit) =>
    handleGetServiceSecurityDetail(deps, unit));
  ipcMain.handle('applyHardeningOverride', (_event, unit) =>
    handleApplyHardeningOverride(deps, unit));
  ipcMain.handle('migrateCronEntry', (_event, entryId) => handleMigrateCronEntry(deps, entryId));
  ipcMain.handle('commitEtcConfigSnapshot', (_event, label) =>
    handleCommitEtcConfigSnapshot(deps, label));
  ipcMain.handle('applyDracutOptimizedConf', () => handleApplyDracutOptimizedConf(deps));
  ipcMain.handle('regenerateInitramfs', () =>
    safeIpc(() => dracutTuning.regenerateInitramfs(sensitiveAuth)));
};
