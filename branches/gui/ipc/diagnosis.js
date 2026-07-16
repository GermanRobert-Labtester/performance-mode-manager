export function register(ipcMain, deps) {
  const {
    diagnosis, applyDiagnosisFix, asFindingId, safeIpc, ipcError, logWarn,
    sanitizeErrorMessage
  } = deps;

  ipcMain.handle('getDiagnosticFindings', async () => {
    try {
      return await diagnosis.getFindings();
    } catch (error) {
      logWarn('IPC getDiagnosticFindings failed:', sanitizeErrorMessage(error));
      return [];
    }
  });

  ipcMain.handle('applyDiagnosisFix', (event, findingId) => safeIpc(async () => {
    const id = asFindingId(findingId);
    if (!id) return ipcError('Invalid finding id');
    return applyDiagnosisFix(id);
  }));
}
