export function register(ipcMain, deps) {
  const {
    codexDiagnostics, linuxSurface, linuxWide, asBpftraceScriptId, asPluginId, asPluginInstallPayload,
    safeIpc, ipcError, logWarn, sanitizeErrorMessage,
  } = deps;

  ipcMain.handle('getCodexSnapshot', async () => {
    try {
      return await codexDiagnostics.getCodexSnapshot();
    } catch (error) {
      logWarn('IPC getCodexSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
    }
  });

  ipcMain.handle('saveSysctlBaseline', () => safeIpc(() => codexDiagnostics.saveSysctlBaseline()));

  ipcMain.handle('runBpftraceScript', (_event, scriptId, durationSec) => safeIpc(async () => {
    const id = asBpftraceScriptId(scriptId);
    if (!id) return ipcError('Invalid bpftrace script id');
    const duration = Number.parseInt(durationSec, 10);
    return codexDiagnostics.runBpftraceScript(id, Number.isFinite(duration) ? duration : 30);
  }));

  ipcMain.handle('checkCodexUpdates', () => safeIpc(async () => {
    let version = '0.0.0';
    try {
      const pkg = JSON.parse(await deps.fsPromises.readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
      version = pkg.version ?? version;
    } catch { /* default */ }
    return codexDiagnostics.checkForUpdates(version);
  }));

  ipcMain.handle('recordOptimisationImpact', (_event, entry) => safeIpc(async () => {
    if (!entry || typeof entry !== 'object') return ipcError('Invalid impact entry');
    return codexDiagnostics.recordOptimisationImpact(entry);
  }));

  ipcMain.handle('getPluginCatalog', (_event, query) => safeIpc(async () => {
    const q = typeof query === 'string' ? query.trim().slice(0, 64) : '';
    return codexDiagnostics.fetchPluginCatalog(q);
  }));

  ipcMain.handle('installPlugin', (_event, payload) => safeIpc(async () => {
    const install = asPluginInstallPayload(payload);
    if (!install) return ipcError('Invalid plugin install payload');
    return codexDiagnostics.installPlugin(install);
  }));

  ipcMain.handle('removePlugin', (_event, pluginId) => safeIpc(async () => {
    const id = asPluginId(pluginId);
    if (!id) return ipcError('Invalid plugin id');
    return codexDiagnostics.removePlugin(id);
  }));

  ipcMain.handle('exportCommunityImpact', (_event, optIn) => safeIpc(async () => {
    return codexDiagnostics.exportCommunityImpact(Boolean(optIn));
  }));

  ipcMain.handle('getLinuxSurfaceSnapshot', () => safeIpc(async () => {
    try {
      return await linuxSurface.getSnapshot();
    } catch (error) {
      logWarn('IPC getLinuxSurfaceSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('getLinuxWideSnapshot', () => safeIpc(async () => {
    try {
      return await linuxWide.getSnapshot();
    } catch (error) {
      logWarn('IPC getLinuxWideSnapshot failed:', sanitizeErrorMessage(error));
      return { timestamp: Date.now(), error: sanitizeErrorMessage(error) };
    }
  }));
}