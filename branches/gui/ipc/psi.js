export function register(ipcMain, deps) {
  const {
    sensitiveAuth, psiService, psiTuning, asPsiTriggers, asPsiRemediationAction,
    safeIpc, ipcError
  } = deps;

  ipcMain.handle('getPsiSnapshot', () => safeIpc(() => psiService.getPsiSnapshot()));

  ipcMain.handle('savePsiTriggers', (_event, triggers) => safeIpc(async () => {
    const valid = asPsiTriggers(triggers);
    if (!valid) return ipcError('Invalid PSI triggers');
    return psiService.saveTriggers(valid);
  }));

  ipcMain.handle('updatePsiBaseline', () => safeIpc(async () => {
    const baseline = await psiService.updateBaselineFromHistory();
    return { success: true, baseline };
  }));

  ipcMain.handle('applyPsiRemediation', (_event, action) => safeIpc(async () => {
    const valid = asPsiRemediationAction(action);
    if (!valid) return ipcError('Invalid remediation action');
    const needsAuth = valid === 'drop_caches' || valid === 'zram_compact';
    return psiTuning.applyRemediation(valid, needsAuth ? sensitiveAuth : null);
  }));
}
