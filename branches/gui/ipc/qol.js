// QOL features that touch the filesystem or Node APIs stay in main.
//
// Session export reads the persistent action log; undo restores pre-action
// snapshots through the kernel interface. The sandboxed renderer only receives
// serialised report bytes and undo outcomes.

export function register(ipcMain, deps) {
  const { exportSession, undoService, asSessionExportFormat, safeIpc, ipcError } = deps;

  ipcMain.handle('exportSession', (_event, format) => safeIpc(async () => {
    const validFormat = asSessionExportFormat(format ?? 'markdown');
    if (!validFormat) return ipcError('Unknown session export format');
    const { content, format: resolved } = await exportSession(validFormat);
    return { success: true, content, format: resolved };
  }));

  ipcMain.handle('undoLastAction', () => safeIpc(async () => {
    const result = await undoService.undoLast();
    if (!result.success) {
      return { success: false, error: result.error ?? 'Nothing to undo' };
    }
    return { success: true, entry: result.entry, rollback: result.rollback ?? null };
  }));

  // `drifted` is passed through so the renderer can say *which* tunable moved
  // rather than just refusing. The refusal itself happens in undo-service.
  ipcMain.handle('redoLastAction', () => safeIpc(async () => {
    const result = await undoService.redoLast();
    if (!result.success) {
      return { success: false, error: result.error ?? 'Nothing to redo', drifted: result.drifted ?? null };
    }
    return { success: true, entry: result.entry, rollback: result.rollback ?? null };
  }));
}