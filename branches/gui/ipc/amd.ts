import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleApplyRyzenadjProfile(deps: Deps, profileId: unknown) {
  const { sensitiveAuth, configSnapshots, ryzenadjService, asRyzenadjProfileId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asRyzenadjProfileId(profileId);
    if (!id) return ipcError('Invalid RyzenAdj profile');
    await configSnapshots.captureStateLogged(`pre-ryzenadj:${id}`);
    return ryzenadjService.applyProfile(id, sensitiveAuth);
  });
}

function handleInstallRyzenadjService(deps: Deps, profileId: unknown) {
  const { sensitiveAuth, ryzenadjService, asRyzenadjProfileId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asRyzenadjProfileId(profileId);
    if (!id) return ipcError('Invalid RyzenAdj profile');
    return ryzenadjService.installPersistentUnit(id, sensitiveAuth);
  });
}

function handleApplyAmdGpuDpmLevel(deps: Deps, payload: { card?: unknown; level?: unknown } | null | undefined) {
  const { sensitiveAuth, amdGpuTuning, asAmdGpuCard, asAmdGpuDpmLevel, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const card = asAmdGpuCard(payload?.card);
    const level = asAmdGpuDpmLevel(payload?.level);
    if (!card || !level) return ipcError('Invalid GPU DPM request');
    return amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { amdService, safeIpc } = deps;
  ipcMain.handle('getAmdSnapshot', () => safeIpc(() => amdService.getAmdSnapshot()));
  ipcMain.handle('applyRyzenadjProfile', (_event, profileId) => handleApplyRyzenadjProfile(deps, profileId));
  ipcMain.handle('installRyzenadjService', (_event, profileId) => handleInstallRyzenadjService(deps, profileId));
  ipcMain.handle('applyAmdGpuDpmLevel', (_event, payload) => handleApplyAmdGpuDpmLevel(deps, payload));
};
