export function register(ipcMain, deps) {
  const {
    sensitiveAuth, unifiedConfig, desktopStability, desktopStabilityTuning, asPid,
    asWorkload, asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue,
    asSchedulerPresetId, asNiceValue, asIoniceClass, asIoniceLevel, asCpulimitPercent,
    asWatchdogDuration, safeIpc, ipcError
  } = deps;

  ipcMain.handle('getDesktopStabilitySnapshot', (_event, workload) => safeIpc(async () => {
    const wl = asWorkload(workload) ?? unifiedConfig.getConfig().workload ?? 'desktop';
    return desktopStability.getDesktopStabilitySnapshot({ workload: wl });
  }));

  ipcMain.handle('applyWatchdogSysctl', (_event, key, value) => safeIpc(async () => {
    const k = asWatchdogSysctlKey(key);
    const v = asKernelSysctlValue(value);
    if (!k || v == null) return ipcError('Invalid watchdog sysctl');
    return desktopStabilityTuning.applyWatchdogSysctl(k, v, sensitiveAuth);
  }));

  ipcMain.handle('applyPanicSysctl', (_event, key, value) => safeIpc(async () => {
    const k = asPanicSysctlKey(key);
    const v = asKernelSysctlValue(value);
    if (!k || v == null) return ipcError('Invalid panic sysctl');
    return desktopStabilityTuning.applyPanicSysctl(k, v, sensitiveAuth);
  }));

  ipcMain.handle('applySchedulerPreset', (_event, presetId) => safeIpc(async () => {
    const id = asSchedulerPresetId(presetId);
    if (!id) return ipcError('Invalid scheduler preset');
    return desktopStabilityTuning.applySchedulerPreset(id);
  }));

  ipcMain.handle('applyProcessNice', (_event, pid, nice) => safeIpc(async () => {
    const safePid = asPid(pid);
    const n = asNiceValue(nice);
    if (safePid == null || n == null) return ipcError('Invalid pid or nice');
    return desktopStabilityTuning.applyProcessNice(safePid, n, sensitiveAuth);
  }));

  ipcMain.handle('applyProcessIonice', (_event, pid, ioClass, level) => safeIpc(async () => {
    const safePid = asPid(pid);
    const cls = asIoniceClass(ioClass);
    const lvl = asIoniceLevel(level);
    if (safePid == null || cls == null || lvl == null) return ipcError('Invalid ionice params');
    return desktopStabilityTuning.applyProcessIonice(safePid, cls, lvl, sensitiveAuth);
  }));

  ipcMain.handle('applyCpulimit', (_event, pid, percent) => safeIpc(async () => {
    const safePid = asPid(pid);
    const lim = asCpulimitPercent(percent);
    if (safePid == null || lim == null) return ipcError('Invalid cpulimit params');
    return desktopStabilityTuning.applyCpulimit(safePid, lim, sensitiveAuth);
  }));

  ipcMain.handle('setSystemdWatchdog', (_event, runtimeSec, rebootSec) => safeIpc(async () => {
    const runtime = asWatchdogDuration(runtimeSec ?? '30s');
    const reboot = asWatchdogDuration(rebootSec ?? '10min');
    if (!runtime || !reboot) return ipcError('Invalid watchdog duration');
    return desktopStabilityTuning.setSystemdWatchdog(runtime, reboot, sensitiveAuth);
  }));
}
