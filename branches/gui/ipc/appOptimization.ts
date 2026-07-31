import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';
import { withFreshAuth } from './withFreshAuth.js';

type Deps = MainProcessDependencies;

function handleSaveRule(deps: Deps, rule: unknown) {
  const { appOptimization, asAppOptimisationRule, safeIpc, ipcError } = deps;
  return safeIpc(() => {
    const safe = asAppOptimisationRule(rule);
    return safe ? appOptimization.saveRule(safe) : ipcError('Invalid application optimisation rule');
  });
}

function handleRemoveRule(deps: Deps, id: unknown) {
  const { appOptimization, asAppOptimisationRuleId, safeIpc, ipcError } = deps;
  return safeIpc(() => {
    const safe = asAppOptimisationRuleId(id);
    return safe ? appOptimization.removeRule(safe) : ipcError('Invalid application optimisation rule id');
  });
}

function handleApplyRule(deps: Deps, id: unknown, pid: unknown) {
  const { appOptimization, sensitiveAuth, asAppOptimisationRuleId, asPid, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safeId = asAppOptimisationRuleId(id);
    const safePid = asPid(pid);
    if (!safeId || safePid == null) return ipcError('Invalid rule id or pid');
    return withFreshAuth(sensitiveAuth, () => appOptimization.applyLiveRule(safeId, safePid));
  });
}

function handleMountTmpfs(deps: Deps, id: unknown) {
  const { appOptimization, sensitiveAuth, asAppOptimisationRuleId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safe = asAppOptimisationRuleId(id);
    if (!safe) return ipcError('Invalid application optimisation rule id');
    return withFreshAuth(sensitiveAuth, (auth) => appOptimization.mountTmpfs(safe, auth));
  });
}

function handleInstallDropIn(deps: Deps, id: unknown, unit: unknown) {
  const {
    appOptimization, sensitiveAuth, asAppOptimisationRuleId, asSystemdServiceUnit, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const safeId = asAppOptimisationRuleId(id);
    const safeUnit = asSystemdServiceUnit(unit);
    if (!safeId || !safeUnit) {
      return ipcError('Invalid rule id or service unit (system-critical units are blocked)');
    }
    return withFreshAuth(sensitiveAuth, (auth) => appOptimization.installSystemdDropIn(safeId, safeUnit, auth));
  });
}

function handleSetWatcher(deps: Deps, enabled: unknown) {
  const { appOptimization, sensitiveAuth, safeIpc } = deps;
  return safeIpc(async () =>
    withFreshAuth(sensitiveAuth, () =>
      (enabled === true ? appOptimization.startWatcher() : appOptimization.stopWatcher())),
  );
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { appOptimization, safeIpc } = deps;
  // Live process/affinity/tmpfs/drop-in mutations require a fresh password.
  ipcMain.handle('getAppOptimizationSnapshot', () => safeIpc(() => appOptimization.getSnapshot()));
  ipcMain.handle('saveAppOptimizationRule', (_event, rule) => handleSaveRule(deps, rule));
  ipcMain.handle('removeAppOptimizationRule', (_event, id) => handleRemoveRule(deps, id));
  ipcMain.handle('applyAppOptimizationRule', (_event, id, pid) => handleApplyRule(deps, id, pid));
  ipcMain.handle('mountAppOptimizationTmpfs', (_event, id) => handleMountTmpfs(deps, id));
  ipcMain.handle('installAppOptimizationDropIn', (_event, id, unit) => handleInstallDropIn(deps, id, unit));
  ipcMain.handle('setAppOptimizationWatcher', (_event, enabled) => handleSetWatcher(deps, enabled));
};
