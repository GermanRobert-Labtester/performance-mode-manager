export function register(ipcMain, deps) {
  const {
    tuning, configSnapshots, PROFILES, asServiceName, asPid, asProfileKey,
    asCustomProfile, safeIpc, ipcError, logWarn, sanitizeErrorMessage
  } = deps;

  ipcMain.handle('stopService', (event, name) => safeIpc(async () => {
    const service = asServiceName(name);
    if (!service) return ipcError('Service is not allowed');
    return tuning.stopService(service);
  }));

  ipcMain.handle('startService', (event, name) => safeIpc(async () => {
    const service = asServiceName(name);
    if (!service) return ipcError('Service is not allowed');
    return tuning.startService(service);
  }));

  ipcMain.handle('killProcess', (event, pid) => safeIpc(async () => {
    const safePid = asPid(pid);
    if (safePid == null) return ipcError('Invalid or protected PID');
    return tuning.killProcess(safePid);
  }));

  ipcMain.handle('getCurrentProfileKey', async () => {
    try {
      return tuning.getCurrentProfileKey();
    } catch (error) {
      logWarn('IPC getCurrentProfileKey failed:', sanitizeErrorMessage(error));
      return null;
    }
  });

  ipcMain.handle('applyProfile', (event, submittedProfile, profileKey) => safeIpc(async () => {
    const key = asProfileKey(profileKey);
    // Built-in profiles are resolved in the main process. The renderer may only
    // submit a profile object for Custom mode, which is still validated by the
    // tuning layer before any host mutation occurs.
    if (key && key !== 'custom') {
      const profile = PROFILES[key];
      if (!profile) return ipcError(`Unknown profile: ${key}`);
      await configSnapshots.captureState(`pre-profile:${key}`).catch(() => {});
      return tuning.applyProfile(profile, key);
    }
    const custom = asCustomProfile(submittedProfile);
    if (!custom) return ipcError('Invalid custom profile payload');
    await configSnapshots.captureState('pre-profile:custom').catch(() => {});
    return tuning.applyProfile(custom, key ?? 'custom');
  }));
}
