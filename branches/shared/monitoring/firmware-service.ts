// Unified firmware update dashboard, OEM hints, NVIDIA firmware, staging orchestration.
import { commandAvailable, execFileAsync } from '../exec.js';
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
import { sanitizeErrorMessage } from '../safe-error.js';
import type { NormalizedFirmwareDevice } from './firmware-intelligence.js';

interface PrivilegedResult {
  readonly success?: boolean;
  readonly stdout?: string;
  readonly stderr?: string;
}

interface AuthSession {
  runPrivileged(command: string, args: readonly string[]): Promise<PrivilegedResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fwupdJson(args: readonly string[], timeout = 30_000): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync('fwupdmgr', [...args, '--json'], { timeout, maxBuffer: 8 * 1024 * 1024 });
  return safeJsonParseObject(stdout, {}) ?? {};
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

  async enableRefreshTimer(authSession: AuthSession | null | undefined) {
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
      const devices = (Array.isArray(payload.Devices) ? payload.Devices : []).map(normalizeFwupdDevice);
      return { timestamp, available: true, devices };
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      logWarn('fwupdmgr get-devices failed:', message);
      return { timestamp, available: true, devices: [], error: message };
    }
  }

  async getFwupdUpdates() {
    const timestamp = Date.now();
    if (!await commandAvailable('fwupdmgr')) {
      return { timestamp, available: false, updates: [] };
    }
    try {
      const payload = await fwupdJson(['get-updates']);
      const updates = (Array.isArray(payload.Devices) ? payload.Devices : []).map(row => normalizeFwupdUpdate(row));
      return { timestamp, available: true, updates };
    } catch (error) {
      const msg = sanitizeErrorMessage(error);
      if (/no updates available|idle/i.test(msg) || (isRecord(error) && error.code === 2)) {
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
      return { timestamp, available: true, error: sanitizeErrorMessage(error) };
    }
  }

  async getOemMonitor() {
    const timestamp = Date.now();
    const dmiValue: unknown = await platformService.readDmi();
    const dmi = isRecord(dmiValue) ? dmiValue : {};
    const sysVendor = typeof dmi.sys_vendor === 'string' ? dmi.sys_vendor : '';
    const productName = typeof dmi.product_name === 'string' ? dmi.product_name : '';
    const biosVersion = typeof dmi.bios_version === 'string' ? dmi.bios_version : '';
    const biosDate = typeof dmi.bios_date === 'string' ? dmi.bios_date : '';
    const channel = resolveOemChannel(sysVendor, productName);
    const biosDevice: NormalizedFirmwareDevice | undefined = (await this.getFwupdDevices()).devices
      .find(device => device.category === 'bios');
    const releaseNoteHints = parseLinuxRelevantReleaseNotes(
      `BIOS ${biosVersion} ${biosDate} IdeaPad touchpad I2C amdgpu AGESA`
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

  async applyFwupdDevice(deviceId: string | null | undefined, authSession: AuthSession | null | undefined) {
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
