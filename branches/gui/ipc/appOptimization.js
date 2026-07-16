export function register(ipcMain, deps) {
  const { appOptimization, sensitiveAuth, asAppOptimisationRule, asAppOptimisationRuleId, asSystemdServiceUnit, asPid, safeIpc, ipcError } = deps;

  async function withAuth(run) {
    const auth = await sensitiveAuth.authenticateFresh();
    if (!auth?.ok) return { success: false, needsAuth: true, error: 'Authentication required' };
    return run(sensitiveAuth);
  }

  ipcMain.handle('getAppOptimizationSnapshot', () => safeIpc(() => appOptimization.getSnapshot()));
  ipcMain.handle('saveAppOptimizationRule', (_event, rule) => safeIpc(() => {
    const safe = asAppOptimisationRule(rule);
    return safe ? appOptimization.saveRule(safe) : ipcError('Invalid application optimisation rule');
  }));
  ipcMain.handle('removeAppOptimizationRule', (_event, id) => safeIpc(() => {
    const safe = asAppOptimisationRuleId(id);
    return safe ? appOptimization.removeRule(safe) : ipcError('Invalid application optimisation rule id');
  }));
  ipcMain.handle('applyAppOptimizationRule', (_event, id, pid) => safeIpc(() => {
    const safeId = asAppOptimisationRuleId(id); const safePid = asPid(pid);
    return safeId && safePid != null ? appOptimization.applyLiveRule(safeId, safePid) : ipcError('Invalid rule id or pid');
  }));
  ipcMain.handle('mountAppOptimizationTmpfs', (_event, id) => safeIpc(async () => {
    const safe = asAppOptimisationRuleId(id);
    if (!safe) return ipcError('Invalid application optimisation rule id');
    return withAuth(auth => appOptimization.mountTmpfs(safe, auth));
  }));
  ipcMain.handle('installAppOptimizationDropIn', (_event, id, unit) => safeIpc(async () => {
    const safeId = asAppOptimisationRuleId(id);
    const safeUnit = asSystemdServiceUnit(unit);
    if (!safeId || !safeUnit) return ipcError('Invalid rule id or service unit (system-critical units are blocked)');
    return withAuth(auth => appOptimization.installSystemdDropIn(safeId, safeUnit, auth));
  }));
  ipcMain.handle('setAppOptimizationWatcher', (_event, enabled) => safeIpc(() => enabled === true ? appOptimization.startWatcher() : appOptimization.stopWatcher()));
}
