import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';
import { isJsonObject } from '../../shared/safe-json.js';

type Deps = MainProcessDependencies;

function handleGetLinuxDeepSnapshot(deps: Deps, query: unknown) {
  const { linuxDeep, safeIpc, logWarn, sanitizeErrorMessage, asLinuxDeepQuery } = deps;
  return safeIpc(async () => {
    try {
      const q = asLinuxDeepQuery(query);
      return await linuxDeep.getSnapshot({ query: q ?? undefined });
    } catch (error) {
      logWarn('IPC getLinuxDeepSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
    }
  });
}

function extractDeepExplanation(snapshot: unknown): {
  summary: string;
  hits: unknown[];
} {
  const snap = isJsonObject(snapshot) ? snapshot : {};
  const crossSubsystem = isJsonObject(snap.crossSubsystem) ? snap.crossSubsystem : {};
  const crossFeatures = isJsonObject(crossSubsystem.features) ? crossSubsystem.features : {};
  const features = isJsonObject(snap.features) ? snap.features : {};
  const explanationValue = crossFeatures['160']
    ?? features['160']
    ?? crossSubsystem.naturalLanguage;
  const explanation = isJsonObject(explanationValue) ? explanationValue : {};
  const data = isJsonObject(explanation.data) ? explanation.data : {};
  const summary = typeof explanation.narrative === 'string'
    ? explanation.narrative
    : typeof data.summary === 'string' ? data.summary : 'No explanation available.';
  return {
    summary,
    hits: Array.isArray(data.hits) ? data.hits : [],
  };
}

function handleExplainLinuxDeep(deps: Deps, query: unknown) {
  const { linuxDeep, safeIpc, logWarn, sanitizeErrorMessage, asLinuxDeepQuery } = deps;
  return safeIpc(async () => {
    try {
      const q = asLinuxDeepQuery(query);
      if (!q) return { success: false, error: 'Query required' };
      const snapshot: unknown = await linuxDeep.getSnapshot({ query: q });
      const { summary, hits } = extractDeepExplanation(snapshot);
      return { success: true, query: q, summary, hits };
    } catch (error) {
      logWarn('IPC explainLinuxDeep failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('getLinuxDeepSnapshot', async (_event, query) => handleGetLinuxDeepSnapshot(deps, query));
  ipcMain.handle('explainLinuxDeep', async (_event, query) => handleExplainLinuxDeep(deps, query));
};

export default register;
