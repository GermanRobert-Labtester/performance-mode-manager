export default function register(ipcMain, deps) {
  const { linuxV5, safeIpc, logWarn, sanitizeErrorMessage, asLinuxV5Query } = deps;

  ipcMain.handle('getLinuxV5Snapshot', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV5Query(query);
      return await linuxV5.getSnapshot({ query: q ?? undefined });
    } catch (error) {
      logWarn('IPC getLinuxV5Snapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('explainLinuxV5', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV5Query(query);
      if (!q) return { success: false, error: 'Query required' };
      const snap = await linuxV5.getSnapshot({ query: q });
      const hits = [];
      for (const [id, feat] of Object.entries(snap.features ?? {})) {
        const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
        if (q.split(/\s+/).some(tok => tok.length > 2 && blob.includes(tok))) {
          hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
        }
      }
      const summary = hits.length
        ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
        : 'No matching V5 narratives for query.';
      return { success: true, query: q, summary, hits: hits.slice(0, 12) };
    } catch (error) {
      logWarn('IPC explainLinuxV5 failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
}
