export function register(ipcMain, deps) {
  const {
    sensitiveAuth, advancedTuning, unifiedConfig, asPid, asThpPolicy,
    asWorkload, asTcpCongestionAlgo, asRealtimePriority, asReadaheadKb, safeIpc, ipcError
  } = deps;

  ipcMain.handle('getAdvancedTuningSnapshot', (_event, workload) => safeIpc(async () => {
    const wl = asWorkload(workload) ?? unifiedConfig.getConfig().workload ?? 'desktop';
    return advancedTuning.getAdvancedTuningSnapshot({ workload: wl });
  }));

  ipcMain.handle('applyThpPolicy', (_event, policy) => safeIpc(async () => {
    const valid = asThpPolicy(policy);
    if (!valid) return ipcError('Invalid THP policy');
    return advancedTuning.applyThpPolicy(valid, sensitiveAuth);
  }));

  ipcMain.handle('applyTcpCongestion', (_event, algorithm) => safeIpc(async () => {
    const algo = asTcpCongestionAlgo(algorithm);
    if (!algo) return ipcError('Invalid congestion algorithm');
    return advancedTuning.applyTcpCongestion(algo);
  }));

  ipcMain.handle('applyRealtimeSched', (_event, pid, priority) => safeIpc(async () => {
    const safePid = asPid(pid);
    const pri = asRealtimePriority(priority ?? 80);
    if (safePid == null || pri == null) return ipcError('Invalid pid or priority');
    return advancedTuning.applyRealtimeSched(safePid, pri, sensitiveAuth);
  }));

  ipcMain.handle('applyBlockReadahead', (_event, device, kb) => safeIpc(async () => {
    const amount = asReadaheadKb(kb);
    return amount != null ? advancedTuning.applyBlockReadahead(device, amount, sensitiveAuth) : ipcError('Invalid read-ahead value');
  }));

  ipcMain.handle('setWorkload', (_event, workload) => safeIpc(async () => {
    const wl = asWorkload(workload);
    if (!wl) return ipcError('Invalid workload');
    const config = await unifiedConfig.saveConfig({ workload: wl });
    return { success: true, config };
  }));
}
