import type { OpenDialogOptions } from 'electron';
import type { MainProcessDependencies } from '../main.js';
import { MAX_IMPORT_BYTES } from '../../shared/tuning/config-portability-service.js';

type Deps = MainProcessDependencies;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function handleExportConfig(deps: Deps, event: { sender: unknown }, format: unknown, config: unknown) {
  const {
    dialog, BrowserWindow, fsPromises, app,
    buildExportDocument, serializeExport, formatForFilename,
    collectHardwareProfile, asExportFormat, asExportConfig, safeIpc, ipcError,
  } = deps;

  return safeIpc(async () => {
    const validFormat = asExportFormat(format);
    if (!validFormat) return ipcError('Unknown export format');
    const validConfig = asExportConfig(config);
    if (!validConfig) return ipcError('Invalid configuration payload');

    const window = BrowserWindow.fromWebContents(event.sender as import('electron').WebContents);
    const stamp = new Date().toISOString().slice(0, 10);
    const options = {
      title: 'Export configuration',
      defaultPath: `performance-mode-manager-${stamp}.${formatForFilename(validFormat)}`,
      filters: [{ name: validFormat.toUpperCase(), extensions: [formatForFilename(validFormat)] }],
    };
    const { canceled, filePath } = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return { success: false, canceled: true };

    const document = buildExportDocument({
      config: validConfig,
      hardware: await collectHardwareProfile(),
      appVersion: app.getVersion(),
    });

    try {
      // 0600: an export carries the user's whole configuration and hardware
      // profile, which is not something to leave world-readable by default.
      await fsPromises.writeFile(filePath, serializeExport(document, validFormat), {
        encoding: 'utf8', mode: 0o600,
      });
    } catch (error) {
      return ipcError(`Could not write ${filePath}: ${errorMessage(error)}`);
    }
    return { success: true, filePath };
  });
}

export function handleImportConfig(deps: Deps, event: { sender: unknown }) {
  const {
    dialog, BrowserWindow, fsPromises,
    parseImport, compareHardware, applyableConfig, collectHardwareProfile,
    safeIpc, ipcError,
  } = deps;

  return safeIpc(async () => {
    const window = BrowserWindow.fromWebContents(event.sender as import('electron').WebContents);
    const options: OpenDialogOptions = {
      title: 'Import configuration',
      properties: ['openFile'],
      filters: [
        { name: 'Configuration', extensions: ['json'] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const { canceled, filePaths } = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (canceled || filePaths.length === 0) return { success: false, canceled: true };

    const filePath = filePaths[0];
    let text: string;
    try {
      // parseImport applies the same limit, but only to a string that is
      // already resident. Statting first keeps a mis-selected disk image or
      // core dump from being read into the main process in full just to be
      // rejected a moment later.
      const { size } = await fsPromises.stat(filePath);
      if (size > MAX_IMPORT_BYTES) {
        return ipcError(
          `The file is too large to be a configuration export (limit ${MAX_IMPORT_BYTES} bytes).`,
        );
      }
      text = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      return ipcError(`Could not read ${filePath}: ${errorMessage(error)}`);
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
      warnings: compareHardware(document.hardware, await collectHardwareProfile()),
    };
  });
}
