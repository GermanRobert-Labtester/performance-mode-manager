import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleApplySchedulerTunable(deps: Deps, key: unknown, value: unknown) {
  const {
    kernelTuning, asSchedulerTunableKey, asSchedulerTunableValue, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const tunableKey = asSchedulerTunableKey(key);
    const tunableValue = asSchedulerTunableValue(value);
    if (!tunableKey || tunableValue == null) return ipcError('Invalid scheduler tunable');
    return kernelTuning.applySchedulerTunable(tunableKey, tunableValue);
  });
}

async function handleGetCurrentCmdline(deps: Deps) {
  const { readCurrentCmdline, logWarn, sanitizeErrorMessage } = deps;
  try {
    return await readCurrentCmdline();
  } catch (error) {
    logWarn('IPC getCurrentCmdline failed:', sanitizeErrorMessage(error));
    return { booted: '', pending: '' };
  }
}

function handleApplyKernelParam(deps: Deps, paramKey: unknown, value: unknown) {
  const { sensitiveAuth, KNOWN_KERNEL_PARAMS, applyKernelParam, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const key = typeof paramKey === 'string' ? paramKey.trim() : '';
    const known = Array.isArray(KNOWN_KERNEL_PARAMS)
      ? KNOWN_KERNEL_PARAMS.some((p: { key?: string }) => p?.key === key)
      : false;
    if (!key || !known) return ipcError('Invalid or unknown kernel parameter');
    return applyKernelParam(key, value == null ? null : String(value), sensitiveAuth);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { KNOWN_KERNEL_PARAMS, kernelTuning, safeIpc } = deps;

  ipcMain.handle('applySchedulerTunable', (_event, key, value) =>
    handleApplySchedulerTunable(deps, key, value));
  ipcMain.handle('runKconfigTuneStep', () =>
    safeIpc(() => kernelTuning.runKconfigTuneStep('gui-kconfig-tune')));
  ipcMain.handle('getKnownKernelParams', () => KNOWN_KERNEL_PARAMS);
  ipcMain.handle('getCurrentCmdline', async () => handleGetCurrentCmdline(deps));
  ipcMain.handle('applyKernelParam', (_event, paramKey, value) =>
    handleApplyKernelParam(deps, paramKey, value));
};
