export function register(ipcMain, deps) {
  const { powertop, sensitiveAuth, logWarn, TRANSLATIONS, sanitizeErrorMessage } = deps;

  ipcMain.handle('getTranslations', () => TRANSLATIONS);

  ipcMain.handle('getPowertopEstimates', async () => {
    try {
      await powertop.refresh();
      return powertop.getProcessEstimates();
    } catch (error) {
      logWarn('IPC getPowertopEstimates failed:', sanitizeErrorMessage(error));
      return { available: false, byName: {} };
    }
  });

  // Soft auth: session sudo soft-cache (default 15s, per-tab; see developer settings).
  ipcMain.handle('authenticate', async (_event, options) => {
    try {
      const opts = options && typeof options === 'object' ? options : {};
      if (typeof opts.tabId === 'string') sensitiveAuth.setCurrentTab(opts.tabId);
      return await sensitiveAuth.authenticate({
        force: opts.force === true,
        tabId: typeof opts.tabId === 'string' ? opts.tabId : undefined,
      });
    } catch (error) {
      logWarn('IPC authenticate failed:', sanitizeErrorMessage(error));
      return { ok: false, error: 'Authentication failed.' };
    }
  });

  // Force re-prompt (sudo -k). Prefer authenticate() for routine GUI actions.
  ipcMain.handle('authenticateFresh', async () => {
    try {
      return await sensitiveAuth.authenticateFresh();
    } catch (error) {
      logWarn('IPC authenticateFresh failed:', sanitizeErrorMessage(error));
      return { ok: false, error: 'Authentication failed.' };
    }
  });
}

