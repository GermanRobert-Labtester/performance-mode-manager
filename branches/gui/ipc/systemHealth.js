export function register(ipcMain, deps) {
  const {
    sensitiveAuth, systemHealth, systemHealthTuning, asJournalVacuumSize,
    asJournalMaxUse, asUsbSysfsPath, asPackageCacheCategory, asDnsDotProvider,
    asCoredumpConfPatch, asMotdScript, safeIpc, ipcError
  } = deps;

  ipcMain.handle('getSystemHealthSnapshot', () => safeIpc(() => systemHealth.getSystemHealthSnapshot()));

  ipcMain.handle('vacuumJournal', (_event, size) => safeIpc(async () => {
    const valid = asJournalVacuumSize(size ?? '500M') ?? '500M';
    return systemHealthTuning.vacuumJournal(valid, sensitiveAuth);
  }));

  ipcMain.handle('setJournaldMaxUse', (_event, value) => safeIpc(async () => {
    const valid = asJournalMaxUse(value);
    if (!valid) return ipcError('Invalid journal size');
    return systemHealthTuning.setJournaldMaxUse(valid, sensitiveAuth);
  }));

  ipcMain.handle('setUsbAutosuspend', (_event, sysfsPath, enable) => safeIpc(async () => {
    const pathValid = asUsbSysfsPath(sysfsPath);
    if (!pathValid) return ipcError('Invalid USB path');
    const result = await systemHealthTuning.setUsbAutosuspend(pathValid, !!enable, sensitiveAuth);
    return result;
  }));

  ipcMain.handle('purgeCoredumps', () => safeIpc(() => systemHealthTuning.purgeCoredumps(sensitiveAuth)));

  ipcMain.handle('updateCoredumpConf', (_event, patch) => safeIpc(async () => {
    const valid = asCoredumpConfPatch(patch);
    if (!valid) return ipcError('Invalid coredump config');
    return systemHealthTuning.updateCoredumpConf(valid, sensitiveAuth);
  }));

  ipcMain.handle('installMotdScript', (_event, script) => safeIpc(async () => {
    const valid = asMotdScript(script);
    if (!valid) return ipcError('Invalid MOTD script');
    return systemHealthTuning.installMotdScript(valid, sensitiveAuth);
  }));

  ipcMain.handle('cleanPackageCache', (_event, category) => safeIpc(async () => {
    const valid = asPackageCacheCategory(category);
    if (!valid) return ipcError('Invalid cache category');
    return systemHealthTuning.cleanPackageCache(valid, sensitiveAuth);
  }));

  ipcMain.handle('applyDnsOverTls', (_event, provider) => safeIpc(async () => {
    const valid = asDnsDotProvider(provider ?? 'cloudflare');
    if (!valid) return ipcError('Invalid DoT provider');
    return systemHealthTuning.applyDnsOverTls(valid, sensitiveAuth);
  }));
}
