import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

/** Surface missing pre-change snapshot so UI can show rollback may be incomplete. */
function attachSnapshotWarning(result: unknown, snap: unknown): unknown {
  if (snap != null || result == null || typeof result !== 'object') return result;
  const row = result as { warnings?: unknown; success?: unknown };
  const warnings = Array.isArray(row.warnings) ? [...row.warnings] : [];
  warnings.push('Pre-change snapshot failed — automatic rollback may be unavailable');
  return { ...row, warnings };
}

function handleStopService(deps: Deps, name: unknown) {
  const { tuning, asServiceName, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const service = asServiceName(name);
    if (!service) return ipcError('Service is not allowed');
    return tuning.stopService(service);
  });
}

function handleStartService(deps: Deps, name: unknown) {
  const { tuning, asServiceName, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const service = asServiceName(name);
    if (!service) return ipcError('Service is not allowed');
    return tuning.startService(service);
  });
}

function handleKillProcess(deps: Deps, pid: unknown) {
  const { tuning, asPid, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safePid = asPid(pid);
    if (safePid == null) return ipcError('Invalid or protected PID');
    return tuning.killProcess(safePid);
  });
}

async function handleGetCurrentProfileKey(deps: Deps) {
  const { tuning, logWarn, sanitizeErrorMessage } = deps;
  try {
    return tuning.getCurrentProfileKey();
  } catch (error) {
    logWarn('IPC getCurrentProfileKey failed:', sanitizeErrorMessage(error));
    return null;
  }
}

function handleApplyProfile(deps: Deps, submittedProfile: unknown, profileKey: unknown) {
  const { tuning, configSnapshots, PROFILES, asProfileKey, asCustomProfile, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const key = asProfileKey(profileKey);
    // Built-in profiles are resolved in the main process. The renderer may only
    // submit a profile object for Custom mode, which is still validated by the
    // tuning layer before any host mutation occurs.
    if (key && key !== 'custom') {
      const profile = Reflect.get(PROFILES, key);
      if (typeof profile !== 'object' || profile === null) return ipcError(`Unknown profile: ${key}`);
      const snap = await configSnapshots.captureStateLogged(`pre-profile:${key}`);
      const result = await tuning.applyProfile(profile, key);
      return attachSnapshotWarning(result, snap);
    }
    const custom = asCustomProfile(submittedProfile);
    if (!custom) return ipcError('Invalid custom profile payload');
    const snap = await configSnapshots.captureStateLogged('pre-profile:custom');
    const result = await tuning.applyProfile(custom, key ?? 'custom');
    return attachSnapshotWarning(result, snap);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('stopService', (_event, name) => handleStopService(deps, name));
  ipcMain.handle('startService', (_event, name) => handleStartService(deps, name));
  ipcMain.handle('killProcess', (_event, pid) => handleKillProcess(deps, pid));
  ipcMain.handle('getCurrentProfileKey', async () => handleGetCurrentProfileKey(deps));
  ipcMain.handle('applyProfile', (_event, submittedProfile, profileKey) =>
    handleApplyProfile(deps, submittedProfile, profileKey));
};
