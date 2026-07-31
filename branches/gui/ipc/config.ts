// Configuration export/import.
//
// All of this lives in main rather than the renderer, and not by preference:
// the renderer is sandboxed with no fs and no Buffer. Main owns the file
// dialogs and the bytes; the renderer only supplies its preferences and
// renders the result.

import type { IpcRegistrar } from './contracts.js';
import { handleExportConfig, handleImportConfig } from './configHandlers.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('exportConfig', (event, format, config) => handleExportConfig(deps, event, format, config));
  ipcMain.handle('importConfig', (event) => handleImportConfig(deps, event));
};
