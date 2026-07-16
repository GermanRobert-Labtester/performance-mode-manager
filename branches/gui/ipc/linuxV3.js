export function register(ipcMain, deps) {
  const { linuxV3, safeIpc, logWarn, sanitizeErrorMessage, asLinuxV3Query } = deps;

  ipcMain.handle('getLinuxV3Snapshot', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV3Query(query);
      return await linuxV3.getSnapshot({ query: q ?? undefined, etcQuery: q ?? undefined });
    } catch (error) {
      logWarn('IPC getLinuxV3Snapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('explainLinuxV3', async (_event, query) => safeIpc(async () => {
    try {
      const q = asLinuxV3Query(query);
      if (!q) return { success: false, error: 'Query required' };
      const snap = await linuxV3.getSnapshot({ query: q, etcQuery: q });
      const hits = [];
      for (const [id, feat] of Object.entries(snap.features ?? {})) {
        const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
        if (q.split(/\s+/).some(tok => tok.length > 2 && blob.includes(tok))) {
          hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
        }
      }
      const summary = hits.length
        ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
        : 'No matching V3 narratives for query.';
      return { success: true, query: q, summary, hits: hits.slice(0, 10) };
    } catch (error) {
      logWarn('IPC explainLinuxV3 failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
}