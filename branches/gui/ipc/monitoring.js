export function register(ipcMain, deps) {
  const {
    monitor, logWarn, sanitizeErrorMessage, kernelEvents, platformHealth,
    dockerService, storageCleanup, rpmHealth, sensitiveAuth,
    asWindowMs, asDockerContainerId, asCleanupActionId, safeIpc, ipcError,
  } = deps;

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

  ipcMain.handle('getKernelEvents', async (_event, windowMs) => {
    try {
      await kernelEvents.refresh();
      return {
        availability: kernelEvents.getAvailability(),
        events: kernelEvents.getRecentEvents({ windowMs: asWindowMs(windowMs) }),
      };
    } catch (error) {
      logWarn('IPC getKernelEvents failed:', sanitizeErrorMessage(error));
      return { availability: { available: false, source: null, reason: 'unknown' }, events: [] };
    }
  });

  ipcMain.handle('getPlatformHealthSnapshot', (_event, options) => safeIpc(async () => {
    const opts = options && typeof options === 'object' ? options : {};
    return platformHealth.getSnapshot(opts);
  }));

  ipcMain.handle('getStorageCleanupPlan', () => safeIpc(() => storageCleanup.scan()));

  ipcMain.handle('executeStorageCleanup', (_event, actionId) => safeIpc(async () => {
    const id = asCleanupActionId(actionId);
    if (!id) return ipcError('Invalid cleanup action');
    return storageCleanup.executeCleanup(id, { authSession: sensitiveAuth });
  }));

  ipcMain.handle('getDockerSnapshot', (_event, workload) => safeIpc(() => dockerService.getSnapshot({ workload: workload ?? 'gaming' })));

  ipcMain.handle('pauseDockerContainer', (_event, containerId) => safeIpc(async () => {
    const id = asDockerContainerId(containerId);
    if (!id) return ipcError('Invalid container id');
    return dockerService.pauseContainer(id);
  }));

  ipcMain.handle('unpauseDockerContainer', (_event, containerId) => safeIpc(async () => {
    const id = asDockerContainerId(containerId);
    if (!id) return ipcError('Invalid container id');
    return dockerService.unpauseContainer(id);
  }));

  ipcMain.handle('getRpmHealthSnapshot', () => safeIpc(() => rpmHealth.getSnapshot()));
}
