export default function register(ipcMain, deps) {
  const { linuxV7, safeIpc, logWarn, sanitizeErrorMessage, asLinuxV7Query } = deps;

  ipcMain.handle('getLinuxV7Snapshot', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV7Query(query);
      return await linuxV7.getSnapshot({ query: q ?? undefined });
    } catch (error) {
      logWarn('IPC getLinuxV7Snapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('explainLinuxV7', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV7Query(query);
      if (!q) return { success: false, error: 'Query required' };
      const snap = await linuxV7.getSnapshot({ query: q });
      const hits = [];
      for (const [id, feat] of Object.entries(snap.features ?? {})) {
        const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
        if (q.split(/\s+/).some(tok => tok.length > 2 && blob.includes(tok))) {
          hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
        }
      }
      const summary = hits.length
        ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
        : 'No matching V7 narratives for query.';
      return { success: true, query: q, summary, hits: hits.slice(0, 12) };
    } catch (error) {
      logWarn('IPC explainLinuxV7 failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
}
