// Laptop/tower platform reads: battery, PCIe topology, PSU estimate, fans, hybrid GPU.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import defaultMonitor from './monitor-service.js';
import systemIntelligence from './system-intelligence-service.js';
import amdService from './amd-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  parsePciGpuTopology,
  parsePciLinkWidth,
  parseHybridGpuState,
  estimatePsuLoad,
  recommendAdaptiveThermal,
} from './firmware-intelligence.js';
import { buildThermalHeadroom } from './cpu-thermal-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

interface MonitorContract {
  getExtendedStats(): Promise<unknown>;
  getSystemStats(): Promise<unknown>;
  getProcessPower(): Promise<unknown>;
}

interface SystemIntelligenceContract {
  getCpuThermalIntelligence(options?: { recordHistory?: boolean }): Promise<unknown>;
}

interface AmdServiceContract {
  getRyzenAdjSnapshot(): Promise<unknown>;
  getAmdgpuTelemetry(): Promise<unknown>;
  listAmdGpuCards(): Promise<unknown>;
}

type DmiField = 'sys_vendor' | 'product_name' | 'product_version' | 'bios_version' | 'bios_date';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function readSysFile(filePath: string): Promise<string> {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

export class PlatformOpsCore {
  protected readonly monitor: MonitorContract;
  protected readonly systemIntelligence: SystemIntelligenceContract;
  protected readonly amd: AmdServiceContract;

  constructor({
    monitor = defaultMonitor,
    systemIntelligenceService = systemIntelligence,
    amd = amdService,
  }: {
    monitor?: MonitorContract;
    systemIntelligenceService?: SystemIntelligenceContract;
    amd?: AmdServiceContract;
  } = {}) {
    this.monitor = monitor;
    this.systemIntelligence = systemIntelligenceService;
    this.amd = amd;
  }
  async readDmi() {
    const fields: readonly DmiField[] = ['sys_vendor', 'product_name', 'product_version', 'bios_version', 'bios_date'];
    const dmi: Record<DmiField, string | null> = {
      sys_vendor: null,
      product_name: null,
      product_version: null,
      bios_version: null,
      bios_date: null,
    };
    for (const field of fields) {
      try {
        dmi[field] = await readSysFile(`/sys/class/dmi/id/${field}`);
      } catch {
        dmi[field] = null;
      }
    }
    return dmi;
  }
  async getBatteryHealth() {
    const timestamp = Date.now();
    const supplies: Array<{
      name: string;
      status: string | null;
      capacityPercent: number | null;
      cycleCount: number | null;
      chargeThresholdPercent: number | null;
      conservationMode: boolean | null;
      ideapadPath: string | null;
    }> = [];
    try {
      const names = await fs.readdir('/sys/class/power_supply');
      for (const name of names) {
        if (!/^BAT/i.test(name)) continue;
        const base = `/sys/class/power_supply/${name}`;
        const read = async (file: string): Promise<string | null> => readSysFile(`${base}/${file}`).catch(() => null);
        const [status, capacity, cycles, chargeThreshold, conservation] = await Promise.all([
          read('status'),
          read('capacity'),
          read('cycle_count'),
          read('charge_control_end_threshold'),
          fs.readFile('/sys/devices/platform/VPC2004:00/conservation_mode', 'utf8').catch(() => null),
        ]);
        supplies.push({
          name,
          status,
          capacityPercent: finiteNumber(capacity),
          cycleCount: finiteNumber(cycles),
          chargeThresholdPercent: finiteNumber(chargeThreshold),
          conservationMode: conservation != null ? Number.parseInt(conservation.trim(), 10) === 1 : null,
          ideapadPath: conservation != null ? '/sys/devices/platform/VPC2004:00/conservation_mode' : null,
        });
      }
    } catch (error) {
      logWarn('battery read failed:', sanitizeErrorMessage(error));
    }
    return { timestamp, supplies, ideapadSupported: supplies.some(s => s.ideapadPath) };
  }
  protected parseChargeThreshold(percent: unknown): number | null {
    const parsed = typeof percent === 'number'
      ? percent
      : (typeof percent === 'string' && /^\d+(?:\.\d+)?$/.test(percent) ? Number(percent) : Number.NaN);
    if (!Number.isFinite(parsed) || parsed < 40 || parsed > 100) return null;
    return Math.round(parsed);
  }
  protected async writeIdeapadConservation(
    ideapadPath: string,
    value: number,
  ): Promise<{ success: true; percent: number; via: string; mode: number } | { success: false; error: string }> {
    try {
      const mode = value <= 60 ? 1 : 0;
      assertSafeSystemPath(ideapadPath, { forWrite: true });
      await fs.writeFile(ideapadPath, `${mode}\n`, 'utf8');
      return { success: true, percent: value, via: 'ideapad_conservation_mode', mode };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }
  async setBatteryChargeThreshold(percent: unknown) {
    const value = this.parseChargeThreshold(percent);
    if (value == null) return { success: false, error: 'Threshold must be 40–100' };
    const battery = await this.getBatteryHealth();
    const bat = battery.supplies[0];
    if (!bat) return { success: false, error: 'No battery sysfs entry found' };
    const thresholdPath = `/sys/class/power_supply/${bat.name}/charge_control_end_threshold`;
    try {
      assertSafeSystemPath(thresholdPath, { forWrite: true });
      await fs.writeFile(thresholdPath, `${value}\n`, 'utf8');
      return { success: true, percent: value };
    } catch {
      if (bat.ideapadPath && value <= 80) {
        return this.writeIdeapadConservation(bat.ideapadPath, value);
      }
      return { success: false, error: 'Charge threshold not writable on this hardware' };
    }
  }
}
