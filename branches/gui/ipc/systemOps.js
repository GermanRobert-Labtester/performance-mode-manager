export function register(ipcMain, deps) {
  const {
    sensitiveAuth, configSnapshots, systemOps, systemdAdmin, systemdHardening,
    cronMigration, etcConfig, dracutTuning, asSystemdUnit, asCronEntryId, safeIpc,
    ipcError
  } = deps;

  ipcMain.handle('getSystemOpsSnapshot', () => safeIpc(() => systemOps.getSystemOpsSnapshot()));

  ipcMain.handle('getServiceSecurityDetail', (_event, unit) => safeIpc(async () => {
    const name = asSystemdUnit(unit);
    if (!name) return ipcError('Invalid systemd unit');
    return systemdAdmin.getServiceSecurityDetail(name);
  }));

  ipcMain.handle('applyHardeningOverride', (_event, unit) => safeIpc(async () => {
    const name = asSystemdUnit(unit);
    if (!name) return ipcError('Invalid systemd unit');
    await configSnapshots.captureState(`pre-hardening:${name}`).catch(() => {});
    return systemdHardening.applyOverride(name, sensitiveAuth);
  }));

  ipcMain.handle('migrateCronEntry', (_event, entryId) => safeIpc(async () => {
    const id = asCronEntryId(entryId);
    if (!id) return ipcError('Invalid cron entry id');
    return cronMigration.applyMigration(id, sensitiveAuth);
  }));

  ipcMain.handle('commitEtcConfigSnapshot', (_event, label) => safeIpc(async () => {
    const safeLabel = typeof label === 'string' && label.length <= 64 && /^[\w.-]+$/.test(label) ? label : 'manual';
    return etcConfig.commitEtcSnapshot(safeLabel, sensitiveAuth);
  }));

  ipcMain.handle('applyDracutOptimizedConf', () => safeIpc(async () => {
    await configSnapshots.captureState('pre-dracut-optimized').catch(() => {});
    return dracutTuning.applyOptimizedConf(sensitiveAuth);
  }));

  ipcMain.handle('regenerateInitramfs', () => safeIpc(() => dracutTuning.regenerateInitramfs(sensitiveAuth)));
}
