import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function configuredWorkload(config: unknown): unknown {
  return typeof config === 'object' && config !== null ? Reflect.get(config, 'workload') : undefined;
}

function handleGetSnapshot(deps: Deps, workload: unknown) {
  const { advancedTuning, unifiedConfig, asWorkload, safeIpc } = deps;
  return safeIpc(async () => {
    const wl = asWorkload(workload) ?? asWorkload(configuredWorkload(unifiedConfig.getConfig())) ?? 'desktop';
    return advancedTuning.getAdvancedTuningSnapshot({ workload: wl });
  });
}

function handleApplyThpPolicy(deps: Deps, policy: unknown) {
  const { advancedTuning, sensitiveAuth, asThpPolicy, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asThpPolicy(policy);
    if (!valid) return ipcError('Invalid THP policy');
    return advancedTuning.applyThpPolicy(valid, sensitiveAuth);
  });
}

function handleApplyTcpCongestion(deps: Deps, algorithm: unknown) {
  const { advancedTuning, asTcpCongestionAlgo, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const algo = asTcpCongestionAlgo(algorithm);
    if (!algo) return ipcError('Invalid congestion algorithm');
    return advancedTuning.applyTcpCongestion(algo);
  });
}

function handleApplyRealtimeSched(deps: Deps, pid: unknown, priority: unknown) {
  const { advancedTuning, sensitiveAuth, asPid, asRealtimePriority, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const safePid = asPid(pid);
    const pri = asRealtimePriority(priority ?? 80);
    if (safePid == null || pri == null) return ipcError('Invalid pid or priority');
    return advancedTuning.applyRealtimeSched(safePid, pri, sensitiveAuth);
  });
}

function handleApplyBlockReadahead(deps: Deps, device: unknown, kb: unknown) {
  const { advancedTuning, sensitiveAuth, asReadaheadKb, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const amount = asReadaheadKb(kb);
    return amount != null
      ? advancedTuning.applyBlockReadahead(device, amount, sensitiveAuth)
      : ipcError('Invalid read-ahead value');
  });
}

function handleSetWorkload(deps: Deps, workload: unknown) {
  const { unifiedConfig, asWorkload, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const wl = asWorkload(workload);
    if (!wl) return ipcError('Invalid workload');
    const config = await unifiedConfig.saveConfig({ workload: wl });
    return { success: true, config };
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('getAdvancedTuningSnapshot', (_event, workload) => handleGetSnapshot(deps, workload));
  ipcMain.handle('applyThpPolicy', (_event, policy) => handleApplyThpPolicy(deps, policy));
  ipcMain.handle('applyTcpCongestion', (_event, algorithm) => handleApplyTcpCongestion(deps, algorithm));
  ipcMain.handle('applyRealtimeSched', (_event, pid, priority) => handleApplyRealtimeSched(deps, pid, priority));
  ipcMain.handle('applyBlockReadahead', (_event, device, kb) => handleApplyBlockReadahead(deps, device, kb));
  ipcMain.handle('setWorkload', (_event, workload) => handleSetWorkload(deps, workload));
};
