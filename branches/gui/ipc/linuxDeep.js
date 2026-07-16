export function register(ipcMain, deps) {
  const { linuxDeep, safeIpc, logWarn, sanitizeErrorMessage, asLinuxDeepQuery } = deps;

  ipcMain.handle('getLinuxDeepSnapshot', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxDeepQuery(query);
      return await linuxDeep.getSnapshot({ query: q ?? undefined });
    } catch (error) {
      logWarn('IPC getLinuxDeepSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('explainLinuxDeep', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxDeepQuery(query);
      if (!q) return { success: false, error: 'Query required' };
      const snap = await linuxDeep.getSnapshot({ query: q });
      const explanation = snap.crossSubsystem?.features?.[160]
        ?? snap.features?.[160]
        ?? snap.crossSubsystem?.naturalLanguage;
      return {
        success: true,
        query: q,
        summary: explanation?.narrative ?? explanation?.data?.summary ?? 'No explanation available.',
        hits: explanation?.data?.hits ?? [],
      };
    } catch (error) {
      logWarn('IPC explainLinuxDeep failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
}