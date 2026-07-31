import type { IpcRegistrar } from './contracts.js';
import { collectLinuxFeatureHits } from './linux-feature-explain.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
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
      const hits = collectLinuxFeatureHits(snap.features, q, 10);
      const summary = hits.length
        ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
        : 'No matching V3 narratives for query.';
      return { success: true, query: q, summary, hits };
    } catch (error) {
      logWarn('IPC explainLinuxV3 failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
};

export default register;
