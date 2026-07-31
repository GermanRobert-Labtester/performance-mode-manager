import type { IpcRegistrar } from './contracts.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  const {
    diagnosis, applyDiagnosisFix, asFindingId, safeIpc, ipcError, logWarn,
    sanitizeErrorMessage, sensitiveAuth,
  } = deps;

  ipcMain.handle('getDiagnosticFindings', async () => {
    try {
      return await diagnosis.getFindings();
    } catch (error) {
      logWarn('IPC getDiagnosticFindings failed:', sanitizeErrorMessage(error));
      return [{
        id: 'diagnosis-unavailable',
        severity: 'critical',
        category: 'monitoring',
        title: 'Diagnostics engine failed',
        detail: sanitizeErrorMessage(error),
      }];
    }
  });

  ipcMain.handle('applyDiagnosisFix', (event, findingId) => safeIpc(async () => {
    const id = asFindingId(findingId);
    if (!id) return ipcError('Invalid finding id');
    return applyDiagnosisFix(id, { authSession: sensitiveAuth });
  }));
};
