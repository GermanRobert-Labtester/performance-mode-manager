import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';
import { isJsonObject } from '../../shared/safe-json.js';
import { withFreshAuth } from './withFreshAuth.js';

type Deps = MainProcessDependencies;

function handleGetMemoryManagementSnapshot(deps: Deps) {
  const { linuxWide, safeIpc, ipcError, logWarn, sanitizeErrorMessage } = deps;
  return safeIpc(async () => {
    try {
      const snap = await linuxWide.getSnapshot();
      return { success: true, memory: snap.subsystems?.memory ?? null, timestamp: snap.timestamp };
    } catch (error) {
      logWarn('IPC getMemoryManagementSnapshot failed:', sanitizeErrorMessage(error));
      return ipcError(sanitizeErrorMessage(error));
    }
  });
}

function handleGetSecuritySnapshot(deps: Deps) {
  const { linuxWide, safeIpc, ipcError, logWarn, sanitizeErrorMessage } = deps;
  return safeIpc(async () => {
    try {
      const snap = await linuxWide.getSnapshot();
      const surface = isJsonObject(snap.surface) ? snap.surface : {};
      const subsystems = isJsonObject(snap.subsystems) ? snap.subsystems : {};
      const securityValue = Reflect.get(subsystems, 'security');
      const security = isJsonObject(securityValue) ? securityValue : {};
      return {
        success: true,
        mac: Reflect.get(surface, 'mac') ?? null,
        selinux: Reflect.get(surface, 'selinux') ?? null,
        apparmor: Reflect.get(surface, 'apparmor') ?? null,
        extended: Reflect.get(security, 'extended') ?? null,
        timestamp: snap.timestamp,
      };
    } catch (error) {
      logWarn('IPC getSecuritySnapshot failed:', sanitizeErrorMessage(error));
      return ipcError(sanitizeErrorMessage(error));
    }
  });
}

function handleApplyOomProtection(deps: Deps, service: unknown, level: unknown) {
  const {
    linuxWideTuning, sensitiveAuth, safeIpc, ipcError, asServiceName, asOomProtectionLevel,
  } = deps;
  return safeIpc(async () => {
    const name = asServiceName(service);
    const lvl = asOomProtectionLevel(level);
    if (!name || !lvl) return ipcError('Invalid OOM protection request');
    return withFreshAuth(sensitiveAuth, (auth) => linuxWideTuning.applyOomScoreAdjust(name, lvl, auth));
  });
}

function handleApplyProcessOomAdj(deps: Deps, pid: unknown, scoreAdj: unknown) {
  const { linuxWideTuning, sensitiveAuth, safeIpc, ipcError, asPid, asOomScoreAdj } = deps;
  return safeIpc(async () => {
    const p = asPid(pid);
    const adj = asOomScoreAdj(scoreAdj);
    if (p == null || adj == null) return ipcError('Invalid process OOM adjust');
    // Must pass the authenticated session — without it the privileged fallback is unreachable.
    return withFreshAuth(sensitiveAuth, (auth) => linuxWideTuning.setProcessOomScoreAdj(p, adj, auth));
  });
}

function handleApplyRestorecon(deps: Deps, filePath: unknown) {
  const { linuxWideTuning, sensitiveAuth, safeIpc, ipcError, asRestoreconPath } = deps;
  return safeIpc(async () => {
    const path = asRestoreconPath(filePath);
    if (!path) return ipcError('Invalid restorecon path');
    return withFreshAuth(sensitiveAuth, (auth) => linuxWideTuning.applyRestorecon(path, auth));
  });
}

function handleApplySetsebool(deps: Deps, booleanName: unknown, value: unknown) {
  const { linuxWideTuning, sensitiveAuth, safeIpc, ipcError, asSelinuxBoolean } = deps;
  return safeIpc(async () => {
    const name = asSelinuxBoolean(booleanName);
    if (!name) return ipcError('Invalid SELinux boolean');
    const on = value !== false && value !== 'off' && value !== 0;
    return withFreshAuth(sensitiveAuth, (auth) => linuxWideTuning.applySetsebool(name, on, auth));
  });
}

function handleApplyMinFreeKbytes(deps: Deps, value: unknown) {
  const { linuxWideTuning, sensitiveAuth, safeIpc, ipcError, asMinFreeKbytes } = deps;
  return safeIpc(async () => {
    const kb = asMinFreeKbytes(value);
    if (kb == null) return ipcError('Invalid min_free_kbytes');
    return withFreshAuth(sensitiveAuth, (auth) => linuxWideTuning.setMinFreeKbytes(kb, auth));
  });
}

function handleApplyRecommendedSwappiness(deps: Deps, value: unknown) {
  const { sensitiveAuth, safeIpc, ipcError, tuning } = deps;
  return safeIpc(async () => {
    const sw = Number.parseInt(String(value), 10);
    if (!Number.isFinite(sw) || sw < 0 || sw > 200) return ipcError('Invalid swappiness');
    // withAuth primes the session; setSwappiness uses its own privileged path.
    // Still require a successful fresh auth so anonymous IPC cannot mutate VM knobs.
    return withFreshAuth(sensitiveAuth, async () => tuning.setSwappiness(sw));
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  // Memory/MAC mutators force a fresh password (no soft cache reuse).
  ipcMain.handle('getMemoryManagementSnapshot', () => handleGetMemoryManagementSnapshot(deps));
  ipcMain.handle('getSecuritySnapshot', () => handleGetSecuritySnapshot(deps));
  ipcMain.handle('applyOomProtection', (_event, service, level) =>
    handleApplyOomProtection(deps, service, level));
  ipcMain.handle('applyProcessOomAdj', (_event, pid, scoreAdj) =>
    handleApplyProcessOomAdj(deps, pid, scoreAdj));
  ipcMain.handle('applyRestorecon', (_event, filePath) => handleApplyRestorecon(deps, filePath));
  ipcMain.handle('applySetsebool', (_event, booleanName, value) =>
    handleApplySetsebool(deps, booleanName, value));
  ipcMain.handle('applyMinFreeKbytes', (_event, value) => handleApplyMinFreeKbytes(deps, value));
  ipcMain.handle('applyRecommendedSwappiness', (_event, value) =>
    handleApplyRecommendedSwappiness(deps, value));
};

export default register;
