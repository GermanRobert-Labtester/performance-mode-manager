import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

async function handleGetPowertopEstimates(deps: Deps) {
  const { powertop, logWarn, sanitizeErrorMessage } = deps;
  try {
    await powertop.refresh();
    return powertop.getProcessEstimates();
  } catch (error) {
    logWarn('IPC getPowertopEstimates failed:', sanitizeErrorMessage(error));
    return { available: false, byName: {} };
  }
}

async function handleAuthenticate(deps: Deps, options: unknown) {
  const { sensitiveAuth, logWarn, sanitizeErrorMessage } = deps;
  try {
    const opts = options && typeof options === 'object' ? options as Record<string, unknown> : {};
    if (typeof opts.tabId === 'string') sensitiveAuth.setCurrentTab(opts.tabId);
    return await sensitiveAuth.authenticate({
      force: opts.force === true,
      tabId: typeof opts.tabId === 'string' ? opts.tabId : undefined,
    });
  } catch (error) {
    logWarn('IPC authenticate failed:', sanitizeErrorMessage(error));
    return { ok: false, error: 'Authentication failed.' };
  }
}

async function handleAuthenticateFresh(deps: Deps) {
  const { sensitiveAuth, logWarn, sanitizeErrorMessage } = deps;
  try {
    return await sensitiveAuth.authenticateFresh();
  } catch (error) {
    logWarn('IPC authenticateFresh failed:', sanitizeErrorMessage(error));
    return { ok: false, error: 'Authentication failed.' };
  }
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { TRANSLATIONS } = deps;

  ipcMain.handle('getTranslations', () => TRANSLATIONS);
  ipcMain.handle('getPowertopEstimates', async () => handleGetPowertopEstimates(deps));
  // Soft auth: session sudo soft-cache (default 15s, per-tab; see developer settings).
  ipcMain.handle('authenticate', async (_event, options) => handleAuthenticate(deps, options));
  // Force re-prompt (sudo -k). Prefer authenticate() for routine GUI actions.
  ipcMain.handle('authenticateFresh', async () => handleAuthenticateFresh(deps));
};
