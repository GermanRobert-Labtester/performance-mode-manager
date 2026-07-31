import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function configuredWorkload(config: unknown): unknown {
  return typeof config === 'object' && config !== null ? Reflect.get(config, 'workload') : undefined;
}

function handleGetSnapshot(deps: Deps, workload: unknown) {
  const { unifiedConfig, desktopStability, asWorkload, safeIpc } = deps;
  return safeIpc(async () => {
    const wl = asWorkload(workload) ?? asWorkload(configuredWorkload(unifiedConfig.getConfig())) ?? 'desktop';
    return desktopStability.getDesktopStabilitySnapshot({ workload: wl });
  });
}

function handleApplyWatchdogSysctl(deps: Deps, key: unknown, value: unknown) {
  const {
    sensitiveAuth, desktopStabilityTuning, asWatchdogSysctlKey, asKernelSysctlValue, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const k = asWatchdogSysctlKey(key);
    const v = asKernelSysctlValue(value);
    if (!k || v == null) return ipcError('Invalid watchdog sysctl');
    return desktopStabilityTuning.applyWatchdogSysctl(k, v, sensitiveAuth);
  });
}

function handleApplyPanicSysctl(deps: Deps, key: unknown, value: unknown) {
  const {
    sensitiveAuth, desktopStabilityTuning, asPanicSysctlKey, asKernelSysctlValue, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const k = asPanicSysctlKey(key);
    const v = asKernelSysctlValue(value);
    if (!k || v == null) return ipcError('Invalid panic sysctl');
    return desktopStabilityTuning.applyPanicSysctl(k, v, sensitiveAuth);
  });
}

function handleApplySchedulerPreset(deps: Deps, presetId: unknown) {
  const { desktopStabilityTuning, asSchedulerPresetId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const id = asSchedulerPresetId(presetId);
    if (!id) return ipcError('Invalid scheduler preset');
    return desktopStabilityTuning.applySchedulerPreset(id);
  });
}

function handleApplyProcessNice(deps: Deps, pid: unknown, nice: unknown) {
  const { sensitiveAuth, desktopStabilityTuning, asPid, asNiceValue, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safePid = asPid(pid);
    const n = asNiceValue(nice);
    if (safePid == null || n == null) return ipcError('Invalid pid or nice');
    return desktopStabilityTuning.applyProcessNice(safePid, n, sensitiveAuth);
  });
}

function handleApplyProcessIonice(deps: Deps, pid: unknown, ioClass: unknown, level: unknown) {
  const {
    sensitiveAuth, desktopStabilityTuning, asPid, asIoniceClass, asIoniceLevel, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const safePid = asPid(pid);
    const cls = asIoniceClass(ioClass);
    const lvl = asIoniceLevel(level);
    if (safePid == null || cls == null || lvl == null) return ipcError('Invalid ionice params');
    return desktopStabilityTuning.applyProcessIonice(safePid, cls, lvl, sensitiveAuth);
  });
}

function handleApplyCpulimit(deps: Deps, pid: unknown, percent: unknown) {
  const { sensitiveAuth, desktopStabilityTuning, asPid, asCpulimitPercent, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safePid = asPid(pid);
    const lim = asCpulimitPercent(percent);
    if (safePid == null || lim == null) return ipcError('Invalid cpulimit params');
    return desktopStabilityTuning.applyCpulimit(safePid, lim, sensitiveAuth);
  });
}

function handleSetSystemdWatchdog(deps: Deps, runtimeSec: unknown, rebootSec: unknown) {
  const { sensitiveAuth, desktopStabilityTuning, asWatchdogDuration, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const runtime = asWatchdogDuration(runtimeSec ?? '30s');
    const reboot = asWatchdogDuration(rebootSec ?? '10min');
    if (!runtime || !reboot) return ipcError('Invalid watchdog duration');
    return desktopStabilityTuning.setSystemdWatchdog(runtime, reboot, sensitiveAuth);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('getDesktopStabilitySnapshot', (_event, workload) => handleGetSnapshot(deps, workload));
  ipcMain.handle('applyWatchdogSysctl', (_event, key, value) => handleApplyWatchdogSysctl(deps, key, value));
  ipcMain.handle('applyPanicSysctl', (_event, key, value) => handleApplyPanicSysctl(deps, key, value));
  ipcMain.handle('applySchedulerPreset', (_event, presetId) => handleApplySchedulerPreset(deps, presetId));
  ipcMain.handle('applyProcessNice', (_event, pid, nice) => handleApplyProcessNice(deps, pid, nice));
  ipcMain.handle('applyProcessIonice', (_event, pid, ioClass, level) =>
    handleApplyProcessIonice(deps, pid, ioClass, level));
  ipcMain.handle('applyCpulimit', (_event, pid, percent) => handleApplyCpulimit(deps, pid, percent));
  ipcMain.handle('setSystemdWatchdog', (_event, runtimeSec, rebootSec) =>
    handleSetSystemdWatchdog(deps, runtimeSec, rebootSec));
};
