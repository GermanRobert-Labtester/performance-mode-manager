export function register(ipcMain, deps) {
  const { monitor, logWarn, sanitizeErrorMessage } = deps;

  const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'];
  for (const method of MONITOR_METHODS) {
    ipcMain.handle(method, async () => {
      try {
        return await deps.monitor[method]();
      } catch (error) {
        deps.logWarn(`IPC ${method} failed:`, deps.sanitizeErrorMessage(error));
        if (method === 'getServices' || method === 'getProcesses') return [];
        if (method === 'getSystemStats') {
          return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
        }
        return { timestamp: Date.now() };
      }
    });
  }

  ipcMain.handle('getProcessPower', async () => {
    try {
      return await monitor.getProcessPower();
    } catch (error) {
      logWarn('IPC getProcessPower failed:', sanitizeErrorMessage(error));
      return [];
    }
  });
}
