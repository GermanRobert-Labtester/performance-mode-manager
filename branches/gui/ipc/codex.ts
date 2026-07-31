import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

async function handleGetCodexSnapshot(deps: Deps) {
  const { codexDiagnostics, logWarn, sanitizeErrorMessage } = deps;
  try {
    return await codexDiagnostics.getCodexSnapshot();
  } catch (error) {
    logWarn('IPC getCodexSnapshot failed:', sanitizeErrorMessage(error));
    return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
  }
}

function handleRunBpftraceScript(deps: Deps, scriptId: unknown, durationSec: unknown) {
  const { codexDiagnostics, asBpftraceScriptId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asBpftraceScriptId(scriptId);
    if (!id) return ipcError('Invalid bpftrace script id');
    const parsed = Number.parseInt(String(durationSec ?? ''), 10);
    // Bound runtime: 1–300s (CRIT-10 resource exhaustion).
    const duration = Number.isFinite(parsed) ? Math.max(1, Math.min(parsed, 300)) : 30;
    return codexDiagnostics.runBpftraceScript(id, duration);
  });
}

function handleCheckCodexUpdates(deps: Deps) {
  const { codexDiagnostics, fsPromises, safeIpc } = deps;
  return safeIpc(async () => {
    let version = '0.0.0';
    try {
      const pkg = JSON.parse(await fsPromises.readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
      version = pkg.version ?? version;
    } catch { /* default */ }
    return codexDiagnostics.checkForUpdates(version);
  });
}

function handleRecordImpact(deps: Deps, entry: unknown) {
  const { codexDiagnostics, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    if (!entry || typeof entry !== 'object') return ipcError('Invalid impact entry');
    return codexDiagnostics.recordOptimisationImpact(entry as never);
  });
}

function handleGetPluginCatalog(deps: Deps, query: unknown) {
  const { codexDiagnostics, safeIpc } = deps;
  return safeIpc(async () => {
    const q = typeof query === 'string' ? query.trim().slice(0, 64) : '';
    return codexDiagnostics.fetchPluginCatalog(q);
  });
}

function handleInstallPlugin(deps: Deps, payload: unknown) {
  const { codexDiagnostics, asPluginInstallPayload, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const install = asPluginInstallPayload(payload);
    if (!install) return ipcError('Invalid plugin install payload');
    return codexDiagnostics.installPlugin(install);
  });
}

function handleRemovePlugin(deps: Deps, pluginId: unknown) {
  const { codexDiagnostics, asPluginId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asPluginId(pluginId);
    if (!id) return ipcError('Invalid plugin id');
    return codexDiagnostics.removePlugin(id);
  });
}

function handleGetLinuxSurfaceSnapshot(deps: Deps) {
  const { linuxSurface, safeIpc, logWarn, sanitizeErrorMessage } = deps;
  return safeIpc(async () => {
    try {
      return await linuxSurface.getSnapshot();
    } catch (error) {
      logWarn('IPC getLinuxSurfaceSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
    }
  });
}

function handleGetLinuxWideSnapshot(deps: Deps) {
  const { linuxWide, safeIpc, logWarn, sanitizeErrorMessage } = deps;
  return safeIpc(async () => {
    try {
      return await linuxWide.getSnapshot();
    } catch (error) {
      logWarn('IPC getLinuxWideSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
    }
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { codexDiagnostics, safeIpc } = deps;

  ipcMain.handle('getCodexSnapshot', async () => handleGetCodexSnapshot(deps));
  ipcMain.handle('saveSysctlBaseline', () => safeIpc(() => codexDiagnostics.saveSysctlBaseline()));
  ipcMain.handle('runBpftraceScript', (_event, scriptId, durationSec) =>
    handleRunBpftraceScript(deps, scriptId, durationSec));
  ipcMain.handle('checkCodexUpdates', () => handleCheckCodexUpdates(deps));
  ipcMain.handle('recordOptimisationImpact', (_event, entry) => handleRecordImpact(deps, entry));
  ipcMain.handle('getPluginCatalog', (_event, query) => handleGetPluginCatalog(deps, query));
  ipcMain.handle('installPlugin', (_event, payload) => handleInstallPlugin(deps, payload));
  ipcMain.handle('removePlugin', (_event, pluginId) => handleRemovePlugin(deps, pluginId));
  ipcMain.handle('exportCommunityImpact', (_event, optIn) =>
    safeIpc(async () => codexDiagnostics.exportCommunityImpact(Boolean(optIn))));
  ipcMain.handle('getLinuxSurfaceSnapshot', () => handleGetLinuxSurfaceSnapshot(deps));
  ipcMain.handle('getLinuxWideSnapshot', () => handleGetLinuxWideSnapshot(deps));
};
