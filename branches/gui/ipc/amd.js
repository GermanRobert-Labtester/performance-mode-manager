export function register(ipcMain, deps) {
  const {
    sensitiveAuth, configSnapshots, amdService, ryzenadjService, amdGpuTuning,
    asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel, safeIpc, ipcError
  } = deps;

  ipcMain.handle('getAmdSnapshot', () => safeIpc(() => amdService.getAmdSnapshot()));

  ipcMain.handle('applyRyzenadjProfile', (_event, profileId) => safeIpc(async () => {
    const id = asRyzenadjProfileId(profileId);
    if (!id) return ipcError('Invalid RyzenAdj profile');
    await configSnapshots.captureState(`pre-ryzenadj:${id}`).catch(() => {});
    return ryzenadjService.applyProfile(id, sensitiveAuth);
  }));

  ipcMain.handle('installRyzenadjService', (_event, profileId) => safeIpc(async () => {
    const id = asRyzenadjProfileId(profileId);
    if (!id) return ipcError('Invalid RyzenAdj profile');
    return ryzenadjService.installPersistentUnit(id, sensitiveAuth);
  }));

  ipcMain.handle('applyAmdGpuDpmLevel', (_event, payload) => safeIpc(async () => {
    const card = asAmdGpuCard(payload?.card);
    const level = asAmdGpuDpmLevel(payload?.level);
    if (!card || !level) return ipcError('Invalid GPU DPM request');
    return amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
  }));
}
