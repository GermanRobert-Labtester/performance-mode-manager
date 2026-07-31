// QOL features that touch the filesystem or Node APIs stay in main.
//
// Session export reads the persistent action log; undo restores pre-action
// snapshots through the kernel interface. The sandboxed renderer only receives
// serialised report bytes and undo outcomes.

import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleExportSession(deps: Deps, format: unknown) {
  const { exportSession, asSessionExportFormat, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const validFormat = asSessionExportFormat(format ?? 'markdown');
    if (!validFormat) return ipcError('Unknown session export format');
    const { content, format: resolved } = await exportSession(validFormat);
    return { success: true, content, format: resolved };
  });
}

function handleUndoLastAction(deps: Deps) {
  const { undoService, safeIpc } = deps;
  return safeIpc(async () => {
    const result = await undoService.undoLast();
    if (!result.success) {
      return { success: false, error: result.error ?? 'Nothing to undo' };
    }
    return { success: true, entry: result.entry, rollback: result.rollback ?? null };
  });
}

function handleRedoLastAction(deps: Deps) {
  const { undoService, safeIpc } = deps;
  return safeIpc(async () => {
    // `drifted` is passed through so the renderer can say *which* tunable moved
    // rather than just refusing. The refusal itself happens in undo-service.
    const result = await undoService.redoLast();
    if (!result.success) {
      return {
        success: false,
        error: result.error ?? 'Nothing to redo',
        drifted: 'drifted' in result ? result.drifted ?? null : null,
      };
    }
    return { success: true, entry: result.entry, rollback: result.rollback ?? null };
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('exportSession', (_event, format) => handleExportSession(deps, format));
  ipcMain.handle('undoLastAction', () => handleUndoLastAction(deps));
  ipcMain.handle('redoLastAction', () => handleRedoLastAction(deps));
};
