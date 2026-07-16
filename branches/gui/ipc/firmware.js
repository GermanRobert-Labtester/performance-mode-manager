export function register(ipcMain, deps) {
  const {
    monitor, sensitiveAuth, configSnapshots, firmwareService, firmwarePolicy,
    firmwareStaging, firmwareValidation, platformService, asFirmwareCategory,
    asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds, asBatteryThreshold,
    safeIpc, ipcError
  } = deps;

  ipcMain.handle('getFirmwareSnapshot', () => safeIpc(() => firmwareService.getFirmwareDashboard()));

  ipcMain.handle('setFirmwarePolicy', (_event, category, action) => safeIpc(async () => {
    const cat = asFirmwareCategory(category);
    const act = asFirmwarePolicyAction(action);
    if (!cat || !act) return ipcError('Invalid firmware policy');
    return firmwarePolicy.setPolicy(cat, act);
  }));

  ipcMain.handle('stageFirmwareUpdates', (_event, ids) => safeIpc(async () => {
    const deviceIds = asFwupdDeviceIds(ids);
    if (!deviceIds) return ipcError('Invalid device id list');
    const [{ devices }, battery, stats] = await Promise.all([
      firmwareService.getFwupdDevices(),
      platformService.getBatteryHealth(),
      monitor.getExtendedStats(),
    ]);
    const selected = devices.filter(d => deviceIds.includes(d.id));
    const onAc = stats?.battery?.status !== 'Discharging';
    const batteryPercent = battery.supplies?.[0]?.capacityPercent ?? null;
    return firmwareStaging.stageDevices(selected, { onAc, batteryPercent });
  }));

  ipcMain.handle('clearFirmwareStaging', () => safeIpc(() => firmwareStaging.clearQueue()));

  ipcMain.handle('enableFwupdRefresh', () => safeIpc(() => firmwareService.enableRefreshTimer(sensitiveAuth)));

  ipcMain.handle('captureFirmwareValidation', (_event, mode) => safeIpc(async () => {
    const label = mode === 'post' ? 'post' : 'pre';
    return firmwareValidation.captureBaseline(label);
  }));

  ipcMain.handle('setBatteryChargeThreshold', (_event, percent) => safeIpc(async () => {
    const threshold = asBatteryThreshold(percent);
    if (threshold == null) return ipcError('Invalid battery threshold');
    return platformService.setBatteryChargeThreshold(threshold);
  }));

  ipcMain.handle('applyFirmwareUpdate', (_event, deviceId) => safeIpc(async () => {
    const id = asFwupdDeviceId(deviceId);
    if (!id) return ipcError('Invalid fwupd device id');
    await configSnapshots.captureState(`pre-firmware:${id}`).catch(() => {});
    return firmwareService.applyFwupdDevice(id, sensitiveAuth);
  }));
}
