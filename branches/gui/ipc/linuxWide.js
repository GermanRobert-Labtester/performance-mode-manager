export function register(ipcMain, deps) {
  const {
    linuxWide, linuxWideTuning, sensitiveAuth, safeIpc, ipcError, logWarn, sanitizeErrorMessage,
    asServiceName, asPid, asOomProtectionLevel, asOomScoreAdj, asRestoreconPath,
    asSelinuxBoolean, asMinFreeKbytes,
  } = deps;

  ipcMain.handle('getMemoryManagementSnapshot', () => safeIpc(async () => {
    try {
      const snap = await linuxWide.getSnapshot();
      return { success: true, memory: snap.subsystems?.memory ?? null, timestamp: snap.timestamp };
    } catch (error) {
      logWarn('IPC getMemoryManagementSnapshot failed:', sanitizeErrorMessage(error));
      return ipcError(sanitizeErrorMessage(error));
    }
  }));

  ipcMain.handle('getSecuritySnapshot', () => safeIpc(async () => {
    try {
      const snap = await linuxWide.getSnapshot();
      const surface = snap.surface ?? {};
      return {
        success: true,
        mac: surface.mac ?? null,
        selinux: surface.selinux ?? null,
        apparmor: surface.apparmor ?? null,
        extended: snap.subsystems?.security?.extended ?? null,
        timestamp: snap.timestamp,
      };
    } catch (error) {
      logWarn('IPC getSecuritySnapshot failed:', sanitizeErrorMessage(error));
      return ipcError(sanitizeErrorMessage(error));
    }
  }));

  async function withAuth(run) {
    const auth = await sensitiveAuth.authenticateFresh();
    if (!auth?.ok) return { success: false, needsAuth: true, error: 'Authentication required' };
    return run(auth);
  }

  ipcMain.handle('applyOomProtection', (_event, service, level) => safeIpc(async () => {
    const name = asServiceName(service);
    const lvl = asOomProtectionLevel(level);
    if (!name || !lvl) return ipcError('Invalid OOM protection request');
    return withAuth(auth => linuxWideTuning.applyOomScoreAdjust(name, lvl, auth));
  }));

  ipcMain.handle('applyProcessOomAdj', (_event, pid, scoreAdj) => safeIpc(async () => {
    const p = asPid(pid);
    const adj = asOomScoreAdj(scoreAdj);
    if (p == null || adj == null) return ipcError('Invalid process OOM adjust');
    return linuxWideTuning.setProcessOomScoreAdj(p, adj);
  }));

  ipcMain.handle('applyRestorecon', (_event, filePath) => safeIpc(async () => {
    const path = asRestoreconPath(filePath);
    if (!path) return ipcError('Invalid restorecon path');
    return withAuth(auth => linuxWideTuning.applyRestorecon(path, auth));
  }));

  ipcMain.handle('applySetsebool', (_event, booleanName, value) => safeIpc(async () => {
    const name = asSelinuxBoolean(booleanName);
    if (!name) return ipcError('Invalid SELinux boolean');
    const on = value !== false && value !== 'off' && value !== 0;
    return withAuth(auth => linuxWideTuning.applySetsebool(name, on, auth));
  }));

  ipcMain.handle('applyMinFreeKbytes', (_event, value) => safeIpc(async () => {
    const kb = asMinFreeKbytes(value);
    if (kb == null) return ipcError('Invalid min_free_kbytes');
    return withAuth(auth => linuxWideTuning.setMinFreeKbytes(kb, auth));
  }));

  ipcMain.handle('applyRecommendedSwappiness', (_event, value) => safeIpc(async () => {
    const sw = Number.parseInt(value, 10);
    if (!Number.isFinite(sw) || sw < 0 || sw > 200) return ipcError('Invalid swappiness');
    return deps.tuning.setSwappiness(sw);
  }));
}

export default register;