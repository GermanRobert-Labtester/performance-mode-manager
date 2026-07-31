import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

const PRIVILEGED_PSI_ACTIONS = new Set(['drop_caches', 'zram_compact']);

function handleSavePsiTriggers(deps: Deps, triggers: unknown) {
  const { sensitiveAuth, psiService, asPsiTriggers, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asPsiTriggers(triggers);
    if (!valid) return ipcError('Invalid PSI triggers');
    // M-02: saving a trigger that will later auto-fire privileged remediation
    // is itself a privileged configuration change — require soft auth now.
    const needsAuth = valid.some(
      (t: { action?: string }) => typeof t?.action === 'string' && PRIVILEGED_PSI_ACTIONS.has(t.action),
    );
    if (needsAuth) {
      const auth = await sensitiveAuth.authenticate();
      if (auth.ok !== true) {
        return ipcError(auth.error || 'Authentication required to save privileged PSI triggers');
      }
    }
    return psiService.saveTriggers(valid);
  });
}

function handleUpdatePsiBaseline(deps: Deps) {
  const { psiService, safeIpc } = deps;
  return safeIpc(async () => {
    const baseline = await psiService.updateBaselineFromHistory();
    return { success: true, baseline };
  });
}

function handleApplyPsiRemediation(deps: Deps, action: unknown) {
  const { sensitiveAuth, psiTuning, asPsiRemediationAction, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asPsiRemediationAction(action);
    if (!valid) return ipcError('Invalid remediation action');
    const needsAuth = valid === 'drop_caches' || valid === 'zram_compact';
    return psiTuning.applyRemediation(valid, needsAuth ? sensitiveAuth : null);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { psiService, safeIpc } = deps;

  ipcMain.handle('getPsiSnapshot', () => safeIpc(() => psiService.getPsiSnapshot()));
  ipcMain.handle('savePsiTriggers', (_event, triggers) => handleSavePsiTriggers(deps, triggers));
  ipcMain.handle('updatePsiBaseline', () => handleUpdatePsiBaseline(deps));
  ipcMain.handle('applyPsiRemediation', (_event, action) => handleApplyPsiRemediation(deps, action));
};
