import type { IpcRegistrar } from './contracts.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  const {
    applyFixDescriptor, systemIntelligence, asIntelligenceFix, sensitiveAuth,
    safeIpc, ipcError, logWarn, sanitizeErrorMessage,
  } = deps;

  ipcMain.handle('getSystemIntelligence', async () => {
    try {
      return await systemIntelligence.getSystemIntelligence({ recordSnapshot: true });
    } catch (error) {
      logWarn('IPC getSystemIntelligence failed:', sanitizeErrorMessage(error));
      return {
        timestamp: Date.now(),
        memory: null,
        boot: { available: false },
        storage: null,
        cpuThermal: null,
        network: null,
      };
    }
  });

  ipcMain.handle('getBootPlotSvg', () => safeIpc(() => systemIntelligence.readBootPlotSvg()));

  ipcMain.handle('applyIntelligenceFix', (_event, fix) => safeIpc(async () => {
    const validated = asIntelligenceFix(fix);
    if (!validated) return ipcError('Invalid intelligence fix');
    // Pass auth session so privileged fixes use the same path as diagnosis (HIGH-06).
    return applyFixDescriptor(validated, { authSession: sensitiveAuth });
  }));
};
