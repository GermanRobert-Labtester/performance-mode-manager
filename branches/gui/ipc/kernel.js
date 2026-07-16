export function register(ipcMain, deps) {
  const {
    sensitiveAuth, KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam,
    kernelTuning, asSchedulerTunableKey, asSchedulerTunableValue, safeIpc, ipcError,
    logWarn, sanitizeErrorMessage
  } = deps;

  ipcMain.handle('applySchedulerTunable', (_event, key, value) => safeIpc(async () => {
    const tunableKey = asSchedulerTunableKey(key);
    const tunableValue = asSchedulerTunableValue(value);
    if (!tunableKey || tunableValue == null) return ipcError('Invalid scheduler tunable');
    return kernelTuning.applySchedulerTunable(tunableKey, tunableValue);
  }));

  ipcMain.handle('runKconfigTuneStep', () => safeIpc(() => kernelTuning.runKconfigTuneStep('gui-kconfig-tune')));

  ipcMain.handle('getKnownKernelParams', () => KNOWN_KERNEL_PARAMS);

  ipcMain.handle('getCurrentCmdline', async () => {
    try {
      return await readCurrentCmdline();
    } catch (error) {
      logWarn('IPC getCurrentCmdline failed:', sanitizeErrorMessage(error));
      return { booted: '', pending: '' };
    }
  });

  ipcMain.handle('applyKernelParam', async (event, paramKey, value) => {
    try {
      return await applyKernelParam(String(paramKey ?? ''), value == null ? null : String(value), sensitiveAuth);
    } catch (error) {
      logWarn('IPC applyKernelParam failed:', sanitizeErrorMessage(error));
      return { success: false, stdout: '', stderr: 'Unexpected error applying kernel parameter.' };
    }
  });
}
