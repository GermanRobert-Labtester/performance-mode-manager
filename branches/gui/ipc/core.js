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

  ipcMain.handle('authenticateFresh', async () => {
    try {
      return await sensitiveAuth.authenticateFresh();
    } catch (error) {
      logWarn('IPC authenticateFresh failed:', sanitizeErrorMessage(error));
      return { ok: false, error: 'Authentication failed.' };
    }
  });
}
