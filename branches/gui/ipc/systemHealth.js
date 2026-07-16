export function register(ipcMain, deps) {
  const {
    sensitiveAuth, systemHealth, systemHealthTuning, asJournalVacuumSize,
    asJournalMaxUse, asUsbSysfsPath, asPackageCacheCategory, asDnsDotProvider,
    asCoredumpConfPatch, asMotdScript, safeIpc, ipcError
  } = deps;

  async function withAuth(run) {
    const auth = await sensitiveAuth.authenticateFresh();
    if (!auth?.ok) return { success: false, needsAuth: true, error: 'Authentication required' };
    return run(sensitiveAuth);
  }

  ipcMain.handle('getSystemHealthSnapshot', () => safeIpc(() => systemHealth.getSystemHealthSnapshot()));

  ipcMain.handle('vacuumJournal', (_event, size) => safeIpc(async () => {
    const valid = asJournalVacuumSize(size ?? '500M') ?? '500M';
    return withAuth(auth => systemHealthTuning.vacuumJournal(valid, auth));
  }));

  ipcMain.handle('setJournaldMaxUse', (_event, value) => safeIpc(async () => {
    const valid = asJournalMaxUse(value);
    if (!valid) return ipcError('Invalid journal size');
    return withAuth(auth => systemHealthTuning.setJournaldMaxUse(valid, auth));
  }));

  ipcMain.handle('setUsbAutosuspend', (_event, sysfsPath, enable) => safeIpc(async () => {
    const pathValid = asUsbSysfsPath(sysfsPath);
    if (!pathValid) return ipcError('Invalid USB path');
    return withAuth(auth => systemHealthTuning.setUsbAutosuspend(pathValid, !!enable, auth));
  }));

  ipcMain.handle('purgeCoredumps', () => safeIpc(() => withAuth(auth => systemHealthTuning.purgeCoredumps(auth))));

  ipcMain.handle('updateCoredumpConf', (_event, patch) => safeIpc(async () => {
    const valid = asCoredumpConfPatch(patch);
    if (!valid) return ipcError('Invalid coredump config');
    return withAuth(auth => systemHealthTuning.updateCoredumpConf(valid, auth));
  }));

  ipcMain.handle('installMotdScript', (_event, script) => safeIpc(async () => {
    const valid = asMotdScript(script);
    if (!valid) return ipcError('Invalid MOTD script — only PMM-generated health MOTD is accepted');
    return withAuth(auth => systemHealthTuning.installMotdScript(valid, auth));
  }));

  ipcMain.handle('cleanPackageCache', (_event, category) => safeIpc(async () => {
    const valid = asPackageCacheCategory(category);
    if (!valid) return ipcError('Invalid cache category');
    return withAuth(auth => systemHealthTuning.cleanPackageCache(valid, auth));
  }));

  ipcMain.handle('applyDnsOverTls', (_event, provider) => safeIpc(async () => {
    const valid = asDnsDotProvider(provider ?? 'cloudflare');
    if (!valid) return ipcError('Invalid DoT provider');
    return withAuth(auth => systemHealthTuning.applyDnsOverTls(valid, auth));
  }));
}
