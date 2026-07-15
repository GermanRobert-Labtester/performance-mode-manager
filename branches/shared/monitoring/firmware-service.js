// Unified firmware update dashboard, OEM hints, NVIDIA firmware, staging orchestration.
import { execFile } from 'child_process';
import { promisify } from 'util';
import { warn as logWarn } from '../log.js';
import {
  normalizeFwupdDevice,
  normalizeFwupdUpdate,
  policyActionForUpdate,
  resolveOemChannel,
  parseNvidiaGspFirmware,
  parseNvidiaVbios,
  parseLinuxRelevantReleaseNotes,
} from './firmware-intelligence.js';
import firmwarePolicy from '../tuning/firmware-policy-service.js';
import firmwareStaging from '../tuning/firmware-staging-service.js';
import firmwareValidation from './firmware-validation-service.js';
import platformService from './platform-service.js';
import { safeJsonParseObject } from '../safe-json.js';

const execFileAsync = promisify(execFile);

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function fwupdJson(args, timeout = 30_000) {
  const { stdout } = await execFileAsync('fwupdmgr', [...args, '--json'], { timeout, maxBuffer: 8 * 1024 * 1024 });
  return safeJsonParseObject(stdout, {});
}

export class FirmwareService {
  async getRefreshTimerStatus() {
    try {
      const { stdout } = await execFileAsync('systemctl', ['is-enabled', 'fwupd-refresh.timer'], { timeout: 5000 });
      const enabled = stdout.trim() === 'enabled';
      const { stdout: activeOut } = await execFileAsync('systemctl', ['is-active', 'fwupd-refresh.timer'], { timeout: 5000 })
        .catch(() => ({ stdout: 'inactive' }));
      return { enabled, active: activeOut.trim() === 'active' };
    } catch {
      return { enabled: false, active: false };
    }
  }

  async enableRefreshTimer(authSession) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const result = await authSession.runPrivileged('systemctl', ['enable', '--now', 'fwupd-refresh.timer']);
    if (result.success === false) return { success: false, error: result.stderr || 'systemctl failed' };
    return { success: true };
  }

  async getFwupdDevices() {
    const timestamp = Date.now();
    if (!await commandAvailable('fwupdmgr')) {
      return { timestamp, available: false, devices: [], note: 'fwupdmgr not installed' };
    }
    try {
      await execFileAsync('fwupdmgr', ['refresh'], { timeout: 45_000 }).catch(() => {});
      const payload = await fwupdJson(['get-devices']);
      const devices = (payload.Devices ?? []).map(normalizeFwupdDevice);
      return { timestamp, available: true, devices };
    } catch (error) {
      logWarn('fwupdmgr get-devices failed:', error?.message || error);
      return { timestamp, available: true, devices: [], error: error?.message || String(error) };
    }
  }

  async getFwupdUpdates() {
    const timestamp = Date.now();
    if (!await commandAvailable('fwupdmgr')) {
      return { timestamp, available: false, updates: [] };
    }
    try {
      const payload = await fwupdJson(['get-updates']);
      const updates = (payload.Devices ?? []).map(row => normalizeFwupdUpdate(row));
      return { timestamp, available: true, updates };
    } catch (error) {
      const msg = error?.message || String(error);
      if (/no updates available|idle/i.test(msg) || error?.code === 2) {
        return { timestamp, available: true, updates: [] };
      }
      return { timestamp, available: true, updates: [], error: msg };
    }
  }

  async getNvidiaFirmware() {
    const timestamp = Date.now();
    if (!await commandAvailable('nvidia-smi')) {
      return {
        timestamp,
        available: false,
        note: 'nvidia-smi not present — no dedicated NVIDIA GPU driver.',
      };
    }
    try {
      const { stdout } = await execFileAsync('nvidia-smi', ['-q'], { timeout: 12_000, maxBuffer: 4 * 1024 * 1024 });
      const gsp = parseNvidiaGspFirmware(stdout);
      const vbios = parseNvidiaVbios(stdout);
      return {
        timestamp,
        available: true,
        gsp,
        vbios,
        regressionsNote: 'Track GSP version across driver updates; regressions are driver-release specific.',
      };
    } catch (error) {
      return { timestamp, available: true, error: error?.message || String(error) };
    }
  }

  async getOemMonitor() {
    const timestamp = Date.now();
    const dmi = await platformService.readDmi();
    const channel = resolveOemChannel(dmi.sys_vendor ?? '', dmi.product_name ?? '');
    const biosDevice = (await this.getFwupdDevices()).devices.find(d => d.category === 'bios');
    const releaseNoteHints = parseLinuxRelevantReleaseNotes(
      `BIOS ${dmi.bios_version ?? ''} ${dmi.bios_date ?? ''} IdeaPad touchpad I2C amdgpu AGESA`
    );
    return {
      timestamp,
      dmi,
      channel,
      lvfsBiosVersion: biosDevice?.version ?? null,
      releaseNoteHints,
    };
  }

  async getDockPeripheralCandidates() {
    const { devices } = await this.getFwupdDevices();
    const dock = devices.filter(d => d.category === 'dock' || d.removable);
    const peripheral = devices.filter(d => d.category === 'peripheral' || d.plugin === 'linux_display');
    return { dock, peripheral };
  }

  async getFirmwareDashboard() {
    const policies = firmwarePolicy.getPolicies();
    const staging = firmwareStaging.listStaged();
    const [fwupdDevices, fwupdUpdates, refreshTimer, nvidia, oem, platform, validationDiff] = await Promise.all([
      this.getFwupdDevices(),
      this.getFwupdUpdates(),
      this.getRefreshTimerStatus(),
      this.getNvidiaFirmware(),
      this.getOemMonitor(),
      platformService.getPlatformSnapshot(),
      firmwareValidation.diffPrePost(),
    ]);

    const devicesWithPolicy = (fwupdDevices.devices ?? []).map(device => ({
      ...device,
      policy: policyActionForUpdate(device.category, policies),
    }));
    const updatesWithPolicy = (fwupdUpdates.updates ?? []).map(update => ({
      ...update,
      policy: policyActionForUpdate(update.category, policies),
    }));

    return {
      timestamp: Date.now(),
      fwupd: {
        ...fwupdDevices,
        updates: updatesWithPolicy,
        refreshTimer,
      },
      devices: devicesWithPolicy,
      policies,
      staging,
      nvidia,
      oem,
      platform,
      validation: validationDiff,
      dockPeripheral: await this.getDockPeripheralCandidates(),
    };
  }

  async applyFwupdDevice(deviceId, authSession) {
    if (!deviceId || !authSession) return { success: false, error: 'Invalid request' };
    await firmwareValidation.captureBaseline('pre');
    const result = await authSession.runPrivileged('fwupdmgr', ['install', deviceId, '--reboot']);
    if (result.success === false) {
      return { success: false, error: result.stderr || result.stdout || 'fwupdmgr install failed' };
    }
    return { success: true, stdout: result.stdout, note: 'Reboot may be required to complete firmware update.' };
  }
}

export default new FirmwareService();