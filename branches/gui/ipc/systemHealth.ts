import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';
import { withFreshAuth } from './withFreshAuth.js';

type Deps = MainProcessDependencies;

function handleVacuumJournal(deps: Deps, size: unknown) {
  const { sensitiveAuth, systemHealthTuning, asJournalVacuumSize, safeIpc } = deps;
  return safeIpc(async () => {
    const valid = asJournalVacuumSize(size ?? '500M') ?? '500M';
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.vacuumJournal(valid, auth));
  });
}

function handleSetJournaldMaxUse(deps: Deps, value: unknown) {
  const { sensitiveAuth, systemHealthTuning, asJournalMaxUse, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asJournalMaxUse(value);
    if (!valid) return ipcError('Invalid journal size');
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.setJournaldMaxUse(valid, auth));
  });
}

function handleSetUsbAutosuspend(deps: Deps, sysfsPath: unknown, enable: unknown) {
  const { sensitiveAuth, systemHealthTuning, asUsbSysfsPath, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const pathValid = asUsbSysfsPath(sysfsPath);
    if (!pathValid) return ipcError('Invalid USB path');
    return withFreshAuth(sensitiveAuth, (auth) =>
      systemHealthTuning.setUsbAutosuspend(pathValid, !!enable, auth));
  });
}

function handleUpdateCoredumpConf(deps: Deps, patch: unknown) {
  const { sensitiveAuth, systemHealthTuning, asCoredumpConfPatch, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asCoredumpConfPatch(patch);
    if (!valid) return ipcError('Invalid coredump config');
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.updateCoredumpConf(valid, auth));
  });
}

function handleInstallMotdScript(deps: Deps, script: unknown) {
  const { sensitiveAuth, systemHealthTuning, asMotdScript, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asMotdScript(script);
    if (!valid) return ipcError('Invalid MOTD script — only PMM-generated health MOTD is accepted');
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.installMotdScript(valid, auth));
  });
}

function handleCleanPackageCache(deps: Deps, category: unknown) {
  const { sensitiveAuth, systemHealthTuning, asPackageCacheCategory, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asPackageCacheCategory(category);
    if (!valid) return ipcError('Invalid cache category');
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.cleanPackageCache(valid, auth));
  });
}

function handleApplyDnsOverTls(deps: Deps, provider: unknown) {
  const { sensitiveAuth, systemHealthTuning, asDnsDotProvider, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asDnsDotProvider(provider ?? 'cloudflare');
    if (!valid) return ipcError('Invalid DoT provider');
    return withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.applyDnsOverTls(valid, auth));
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { sensitiveAuth, systemHealth, systemHealthTuning, safeIpc } = deps;

  // High-impact system mutators always force a fresh password (no soft cache).
  ipcMain.handle('getSystemHealthSnapshot', () => safeIpc(() => systemHealth.getSystemHealthSnapshot()));
  ipcMain.handle('vacuumJournal', (_event, size) => handleVacuumJournal(deps, size));
  ipcMain.handle('setJournaldMaxUse', (_event, value) => handleSetJournaldMaxUse(deps, value));
  ipcMain.handle('setUsbAutosuspend', (_event, sysfsPath, enable) =>
    handleSetUsbAutosuspend(deps, sysfsPath, enable));
  ipcMain.handle('purgeCoredumps', () =>
    safeIpc(() => withFreshAuth(sensitiveAuth, (auth) => systemHealthTuning.purgeCoredumps(auth))));
  ipcMain.handle('updateCoredumpConf', (_event, patch) => handleUpdateCoredumpConf(deps, patch));
  ipcMain.handle('installMotdScript', (_event, script) => handleInstallMotdScript(deps, script));
  ipcMain.handle('cleanPackageCache', (_event, category) => handleCleanPackageCache(deps, category));
  ipcMain.handle('applyDnsOverTls', (_event, provider) => handleApplyDnsOverTls(deps, provider));
};
