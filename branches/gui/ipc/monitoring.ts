import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'] as const;
type MonitorMethod = (typeof MONITOR_METHODS)[number];

async function callMonitorMethod(deps: Deps, method: MonitorMethod): Promise<unknown> {
  const { monitor } = deps;
  switch (method) {
    case 'getServices': return monitor.getServices();
    case 'getProcesses': return monitor.getProcesses();
    case 'getSystemStats': return monitor.getSystemStats();
    case 'getExtendedStats': return monitor.getExtendedStats();
  }
}

function emptyMonitorFallback(method: MonitorMethod): unknown {
  if (method === 'getServices' || method === 'getProcesses') return [];
  if (method === 'getSystemStats') {
    return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
  }
  return { timestamp: Date.now() };
}

async function handleMonitorMethod(deps: Deps, method: MonitorMethod): Promise<unknown> {
  try {
    return await callMonitorMethod(deps, method);
  } catch (error) {
    deps.logWarn(`IPC ${method} failed:`, deps.sanitizeErrorMessage(error));
    return emptyMonitorFallback(method);
  }
}

async function handleGetProcessPower(deps: Deps) {
  const { monitor, logWarn, sanitizeErrorMessage } = deps;
  try {
    return await monitor.getProcessPower();
  } catch (error) {
    logWarn('IPC getProcessPower failed:', sanitizeErrorMessage(error));
    return [];
  }
}

async function handleGetKernelEvents(deps: Deps, windowMs: unknown) {
  const { kernelEvents, asWindowMs, logWarn, sanitizeErrorMessage } = deps;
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
}

function handleGetPlatformHealthSnapshot(deps: Deps, options: unknown) {
  const { platformHealth, safeIpc } = deps;
  return safeIpc(async () => {
    const opts = options && typeof options === 'object' ? options : {};
    return platformHealth.getSnapshot(opts);
  });
}

function handleExecuteStorageCleanup(deps: Deps, actionId: unknown) {
  const { storageCleanup, sensitiveAuth, asCleanupActionId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asCleanupActionId(actionId);
    if (!id) return ipcError('Invalid cleanup action');
    return storageCleanup.executeCleanup(id, { authSession: sensitiveAuth });
  });
}

function handlePauseDockerContainer(deps: Deps, containerId: unknown) {
  const { dockerService, asDockerContainerId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asDockerContainerId(containerId);
    if (!id) return ipcError('Invalid container id');
    return dockerService.pauseContainer(id);
  });
}

function handleUnpauseDockerContainer(deps: Deps, containerId: unknown) {
  const { dockerService, asDockerContainerId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asDockerContainerId(containerId);
    if (!id) return ipcError('Invalid container id');
    return dockerService.unpauseContainer(id);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { dockerService, storageCleanup, rpmHealth, safeIpc } = deps;

  for (const method of MONITOR_METHODS) {
    ipcMain.handle(method, async () => handleMonitorMethod(deps, method));
  }

  ipcMain.handle('getProcessPower', async () => handleGetProcessPower(deps));
  ipcMain.handle('getKernelEvents', async (_event, windowMs) => handleGetKernelEvents(deps, windowMs));
  ipcMain.handle('getPlatformHealthSnapshot', (_event, options) =>
    handleGetPlatformHealthSnapshot(deps, options));
  ipcMain.handle('getStorageCleanupPlan', () => safeIpc(() => storageCleanup.scan()));
  ipcMain.handle('executeStorageCleanup', (_event, actionId) =>
    handleExecuteStorageCleanup(deps, actionId));
  ipcMain.handle('getDockerSnapshot', (_event, workload) =>
    safeIpc(() => dockerService.getSnapshot({ workload: workload ?? 'gaming' })));
  ipcMain.handle('pauseDockerContainer', (_event, containerId) =>
    handlePauseDockerContainer(deps, containerId));
  ipcMain.handle('unpauseDockerContainer', (_event, containerId) =>
    handleUnpauseDockerContainer(deps, containerId));
  ipcMain.handle('getRpmHealthSnapshot', () => safeIpc(() => rpmHealth.getSnapshot()));
};
