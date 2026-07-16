// Configuration export/import.
//
// All of this lives in main rather than the renderer, and not by preference:
// the renderer is sandboxed with no fs and no Buffer. Main owns the file
// dialogs and the bytes; the renderer only supplies its preferences and
// renders the result.

export function register(ipcMain, deps) {
  const {
    dialog, BrowserWindow, fsPromises, app,
    buildExportDocument, serializeExport, formatForFilename,
    parseImport, compareHardware, applyableConfig, collectHardwareProfile,
    asExportFormat, asExportConfig, safeIpc, ipcError
  } = deps;

  ipcMain.handle('exportConfig', (event, format, config) => safeIpc(async () => {
    const validFormat = asExportFormat(format);
    if (!validFormat) return ipcError('Unknown export format');
    const validConfig = asExportConfig(config);
    if (!validConfig) return ipcError('Invalid configuration payload');

    const window = BrowserWindow.fromWebContents(event.sender);
    const stamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      title: 'Export configuration',
      defaultPath: `performance-mode-manager-${stamp}.${formatForFilename(validFormat)}`,
      filters: [{ name: validFormat.toUpperCase(), extensions: [formatForFilename(validFormat)] }]
    });
    if (canceled || !filePath) return { success: false, canceled: true };

    const document = buildExportDocument({
      config: validConfig,
      hardware: await collectHardwareProfile(),
      appVersion: app.getVersion()
    });

    try {
      // 0600: an export carries the user's whole configuration and hardware
      // profile, which is not something to leave world-readable by default.
      await fsPromises.writeFile(filePath, serializeExport(document, validFormat), { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      return ipcError(`Could not write ${filePath}: ${error.message}`);
    }
    return { success: true, filePath };
  }));

  ipcMain.handle('importConfig', (event) => safeIpc(async () => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: 'Import configuration',
      properties: ['openFile'],
      filters: [
        { name: 'Configuration', extensions: ['json'] },
        { name: 'All files', extensions: ['*'] }
      ]
    });
    if (canceled || filePaths.length === 0) return { success: false, canceled: true };

    const filePath = filePaths[0];
    let text;
    try {
      text = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      return ipcError(`Could not read ${filePath}: ${error.message}`);
    }

    const format = /\.json$/i.test(filePath) ? 'json' : null;
    const { document, errors } = parseImport(text, format);
    if (!document) return ipcError(errors[0] ?? 'The file is not a configuration export.');

    const { config, ignored } = applyableConfig(document.config);
    return {
      success: true,
      filePath,
      config,
      ignored,
      exportedAt: document.exportedAt ?? null,
      exportedBy: document.application?.version ?? null,
      warnings: compareHardware(document.hardware, await collectHardwareProfile())
    };
  }));
}
