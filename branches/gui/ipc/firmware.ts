import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleSetFirmwarePolicy(deps: Deps, category: unknown, action: unknown) {
  const { firmwarePolicy, asFirmwareCategory, asFirmwarePolicyAction, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const cat = asFirmwareCategory(category);
    const act = asFirmwarePolicyAction(action);
    if (!cat || !act) return ipcError('Invalid firmware policy');
    return firmwarePolicy.setPolicy(cat, act);
  });
}

function handleStageFirmwareUpdates(deps: Deps, ids: unknown) {
  const {
    monitor, firmwareService, firmwareStaging, platformService, asFwupdDeviceIds, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const deviceIds = asFwupdDeviceIds(ids);
    if (!deviceIds) return ipcError('Invalid device id list');
    const [{ devices }, battery, stats] = await Promise.all([
      firmwareService.getFwupdDevices(),
      platformService.getBatteryHealth(),
      monitor.getExtendedStats(),
    ]);
    const selected = Array.isArray(devices)
      ? devices.filter((device: unknown) => {
          if (typeof device !== 'object' || device === null) return false;
          const id = Reflect.get(device, 'id');
          return typeof id === 'string' && deviceIds.includes(id);
        })
      : [];
    const onAc = stats?.battery?.status !== 'Discharging';
    const batteryPercent = battery.supplies?.[0]?.capacityPercent ?? null;
    return firmwareStaging.stageDevices(selected, { onAc, batteryPercent });
  });
}

function handleCaptureFirmwareValidation(deps: Deps, mode: unknown) {
  const { firmwareValidation, safeIpc } = deps;
  return safeIpc(async () => {
    const label = mode === 'post' ? 'post' : 'pre';
    return firmwareValidation.captureBaseline(label);
  });
}

function handleSetBatteryChargeThreshold(deps: Deps, percent: unknown) {
  const { platformService, asBatteryThreshold, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const threshold = asBatteryThreshold(percent);
    if (threshold == null) return ipcError('Invalid battery threshold');
    return platformService.setBatteryChargeThreshold(threshold);
  });
}

function handleApplyFirmwareUpdate(deps: Deps, deviceId: unknown) {
  const {
    sensitiveAuth, configSnapshots, firmwareService, asFwupdDeviceId, safeIpc, ipcError,
  } = deps;
  return safeIpc(async () => {
    const id = asFwupdDeviceId(deviceId);
    if (!id) return ipcError('Invalid fwupd device id');
    await configSnapshots.captureStateLogged(`pre-firmware:${id}`);
    return firmwareService.applyFwupdDevice(id, sensitiveAuth);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { sensitiveAuth, firmwareService, firmwareStaging, safeIpc } = deps;

  ipcMain.handle('getFirmwareSnapshot', () => safeIpc(() => firmwareService.getFirmwareDashboard()));
  ipcMain.handle('setFirmwarePolicy', (_event, category, action) =>
    handleSetFirmwarePolicy(deps, category, action));
  ipcMain.handle('stageFirmwareUpdates', (_event, ids) => handleStageFirmwareUpdates(deps, ids));
  ipcMain.handle('clearFirmwareStaging', () => safeIpc(() => firmwareStaging.clearQueue()));
  ipcMain.handle('enableFwupdRefresh', () => safeIpc(() => firmwareService.enableRefreshTimer(sensitiveAuth)));
  ipcMain.handle('captureFirmwareValidation', (_event, mode) => handleCaptureFirmwareValidation(deps, mode));
  ipcMain.handle('setBatteryChargeThreshold', (_event, percent) =>
    handleSetBatteryChargeThreshold(deps, percent));
  ipcMain.handle('applyFirmwareUpdate', (_event, deviceId) => handleApplyFirmwareUpdate(deps, deviceId));
};
