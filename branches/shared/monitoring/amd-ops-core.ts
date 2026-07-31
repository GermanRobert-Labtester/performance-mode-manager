// Live AMD CPU/APU/GPU reads — RyzenAdj, amdgpu telemetry, ROCm, AGESA.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import defaultMonitor from './monitor-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  AMD_APU_PROFILES,
  AMD_PSTATE_MODES,
  AMD_KERNEL_PARAMS,
  classifyAmdCpuFamily,
  parseRyzenAdjInfo,
  detectApuScenario,
  parseAmdPstateStatus,
  parseAmdPstateFromCmdline,
  parseAmdgpuDmesgFirmware,
  compareFirmwareOnDisk,
  parseRocmSmiSections,
  lookupAgesaIssues,
  parseAgesaFromText,
  parseAmdctlList,
  summarizeInfinityFabric,
} from './amd-intelligence.js';
import { readCurrentCmdline } from '../tuning/kernel-cmdline-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';

interface MonitorContract {
  getExtendedStats(): Promise<unknown>;
  sampleProcesses(): Promise<unknown>;
}

export interface AmdGpuCard {
  readonly card: string;
  readonly base: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function errorField(error: unknown, key: 'stdout' | 'stderr'): string {
  if (!isRecord(error)) return '';
  return typeof error[key] === 'string' ? error[key] : '';
}

export function finiteTextNumber(value: string | null, integer = false): number | null {
  if (value == null || value.trim() === '') return null;
  const parsed = integer ? Number.parseInt(value, 10) : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function readSysFile(filePath: string): Promise<string> {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

export async function commandOutput(binary: string, args: readonly string[], timeout = 20_000): Promise<string> {
  const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

export async function readHwmonMetric(base: string, names: readonly string[]): Promise<number | null> {
  for (const name of names) {
    try {
      const value = await readSysFile(`${base}/${name}`);
      const n = Number.parseFloat(value);
      if (Number.isFinite(n)) return n;
    } catch {
      // optional metric
    }
  }
  return null;
}

export class AmdOpsCore {
  protected readonly monitor: MonitorContract;

  constructor({ monitor = defaultMonitor }: { monitor?: MonitorContract } = {}) {
    this.monitor = monitor;
  }
  async getHardwareContext() {
    const extendedValue: unknown = await this.monitor.getExtendedStats().catch(() => ({}));
    const extended = isRecord(extendedValue) ? extendedValue : {};
    const cpuDetails = isRecord(extended.cpuDetails) ? extended.cpuDetails : {};
    const battery = isRecord(extended.battery) ? extended.battery : {};
    const modelName = typeof cpuDetails.modelName === 'string' ? cpuDetails.modelName : '';
    const onBattery = battery.status === 'Discharging';
    const classification = classifyAmdCpuFamily(modelName);
    return { modelName, onBattery, ...classification };
  }
  async getRyzenAdjSnapshot() {
    const timestamp = Date.now();
    const available = await commandAvailable('ryzenadj');
    let info = null;
    let error = null;
    if (available) {
      try {
        const stdout = await commandOutput('ryzenadj', ['--info'], 12_000);
        info = parseRyzenAdjInfo(stdout);
      } catch (err) {
        const stderr = errorField(err, 'stderr');
        const stdout = errorField(err, 'stdout');
        if (/secure boot|not writeable|Unable to init ryzenadj/i.test(`${stderr}\n${stdout}`)) {
          error = 'RyzenAdj cannot access SMU (Secure Boot on or PCI bus not writable). Disable Secure Boot or add iomem=relaxed.';
        } else {
          error = sanitizeErrorMessage(err);
        }
        logWarn('ryzenadj --info failed:', error);
      }
    }
    return {
      timestamp,
      available,
      info,
      error,
      profiles: AMD_APU_PROFILES,
    };
  }
  async getAmdPstateSnapshot() {
    const timestamp = Date.now();
    let status = 'unknown';
    try {
      status = parseAmdPstateStatus(await readSysFile('/sys/devices/system/cpu/amd_pstate/status'));
    } catch {
      // driver absent
    }
    const cmdline = await readCurrentCmdline();
    const bootParam = parseAmdPstateFromCmdline(cmdline.booted);
    const pendingParam = parseAmdPstateFromCmdline(cmdline.pending);
    return {
      timestamp,
      status,
      bootParam,
      pendingParam,
      modes: AMD_PSTATE_MODES,
      driverPresent: status !== 'unknown',
    };
  }
  async listAmdGpuCards(): Promise<AmdGpuCard[]> {
    const cards: AmdGpuCard[] = [];
    try {
      const entries = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of entries) {
        const base = `/sys/class/drm/${card}/device`;
        try {
          await fs.access(`${base}/vendor`);
          const vendor = await readSysFile(`${base}/vendor`);
          if (vendor !== '0x1002') continue;
          cards.push({ card, base });
        } catch {
          // not an AMD device node
        }
      }
    } catch (error) {
      logWarn('drm card enumeration failed:', sanitizeErrorMessage(error));
    }
    return cards;
  }
  async readCardTelemetry(card: AmdGpuCard) {
    const { card: cardId, base } = card;
    const hwmonBase = `${base}/hwmon`;
    let hwmonDir = null;
    try {
      const hwmons = await fs.readdir(hwmonBase);
      hwmonDir = hwmons[0] ? `${hwmonBase}/${hwmons[0]}` : null;
    } catch {
      hwmonDir = null;
    }
    const read = async (rel: string): Promise<string | null> => {
      try {
        return await readSysFile(`${base}/${rel}`);
      } catch {
        return null;
      }
    };
    const hwmon = async (names: readonly string[]): Promise<number | null> => (
      hwmonDir ? readHwmonMetric(hwmonDir, names) : null
    );

    const [vbios, dpmLevel, busyPct, memUsed, memTotal] = await Promise.all([
      read('vbios_version'),
      read('power_dpm_force_performance_level'),
      read('gpu_busy_percent'),
      read('mem_info_vram_used'),
      read('mem_info_vram_total'),
    ]);

    const edgeTemp = await hwmon(['temp1_input', 'temp2_input']);
    const junctionTemp = await hwmon(['temp2_input', 'temp3_input']);
    const hotspotTemp = await hwmon(['temp3_input']);
    const fanRpm = await hwmon(['fan1_input']);
    const powerUw = await hwmon(['power1_average', 'power1_input']);
    const gpuClock = await hwmon(['freq1_input']);
    const memClock = await hwmon(['freq2_input']);

    let odClk = null;
    try {
      odClk = await readSysFile(`${base}/pp_od_clk_voltage`);
    } catch {
      odClk = null;
    }

    return {
      card: cardId,
      vbios,
      dpmLevel,
      busyPercent: finiteTextNumber(busyPct),
      vramUsedBytes: finiteTextNumber(memUsed, true),
      vramTotalBytes: finiteTextNumber(memTotal, true),
      edgeTempC: edgeTemp != null ? edgeTemp / 1000 : null,
      junctionTempC: junctionTemp != null ? junctionTemp / 1000 : null,
      hotspotTempC: hotspotTemp != null ? hotspotTemp / 1000 : null,
      fanRpm,
      powerW: powerUw != null ? powerUw / 1e6 : null,
      gpuClockMhz: gpuClock != null ? gpuClock / 1_000_000 : null,
      memClockMhz: memClock != null ? memClock / 1_000_000 : null,
      overdriveAvailable: !!odClk,
      odClkVoltage: odClk,
    };
  }
  async getAmdgpuTelemetry() {
    const timestamp = Date.now();
    const cards = await this.listAmdGpuCards();
    const devices = await Promise.all(cards.map(card => this.readCardTelemetry(card)));
    const tools = {
      radeontop: await commandAvailable('radeontop'),
      amdgpuTop: await commandAvailable('amdgpu_top'),
      rocmSmi: await commandAvailable('rocm-smi'),
      amdSmi: await commandAvailable('amd-smi'),
    };
    return { timestamp, devices, tools };
  }
  async getFirmwareTracker() {
    const timestamp = Date.now();
    let dmesgLines: string[] = [];
    try {
      if (await commandAvailable('journalctl')) {
        const out = await commandOutput('journalctl', ['-k', '-g', 'amdgpu', '--no-pager', '-q'], 15_000);
        dmesgLines = out.split('\n').slice(-200);
      }
    } catch {
      try {
        const out = await commandOutput('dmesg', ['--color=never'], 8000);
        dmesgLines = out.split('\n').filter(l => /amdgpu/i.test(l)).slice(-200);
      } catch {
        // restricted
      }
    }
    const loaded = parseAmdgpuDmesgFirmware(dmesgLines);
    let diskFiles: string[] = [];
    try {
      const dir = '/lib/firmware/amdgpu';
      assertSafeSystemPath(dir, { forWrite: false });
      diskFiles = (await fs.readdir(dir)).filter(f => f.endsWith('.bin')).map(f => `amdgpu/${f}`);
    } catch {
      // firmware tree unreadable
    }
    const compare = compareFirmwareOnDisk(loaded, diskFiles);
    return { timestamp, ...compare, dmesgSample: dmesgLines.slice(-5) };
  }
}
