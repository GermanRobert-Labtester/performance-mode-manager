// Storage and thermal intelligence methods.
import {
  SystemIntelligenceMemoryBoot,
  isRecord,
  readSys,
  commandOutput,
  HISTORY_DIR,
  normalizeMonitorStats,
  normalizeCpuDetails,
  normalizeBatteryDetails,
} from './system-intelligence-memory-boot.js';
import os from 'os';
import type { SensorReading } from './cpu-thermal-intelligence.js';
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import {
  classifyBlockDevice,
  parseSchedulerFile,
  recommendScheduler,
  parseDiskstatsLine,
  computeIoLatencySnapshot,
  parseFstrimTimerStatus,
  parseFilefragSummary,
} from './storage-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  parseThermalZones,
  pickPrimaryTempC,
  parseSensorsText,
  detectFrequencyThrottle,
  buildThermalHeadroom,
  appendThermalSample,
  correlateThrottleEvents,
  recommendGovernor,
  recommendEpp,
  parseEppState,
  buildThermalSparkline,
  EPP_PRESETS,
} from './cpu-thermal-intelligence.js';

export class SystemIntelligenceStorageThermal extends SystemIntelligenceMemoryBoot {
  // Implemented on SystemIntelligenceOps (subclass); declared here for type visibility.
  async loadThermalHistory(): Promise<import('./cpu-thermal-intelligence.js').ThermalSample[]> {
    return [];
  }
  async saveThermalHistory(samples: readonly import('./cpu-thermal-intelligence.js').ThermalSample[]): Promise<import('./cpu-thermal-intelligence.js').ThermalSample[]> {
    return [...samples];
  }

  async listBlockDevices() {
    const names = await fs.readdir('/sys/block');
    const devices: Array<{
      readonly name: string;
      readonly deviceClass: ReturnType<typeof classifyBlockDevice>;
      readonly model: string;
      readonly rotational: boolean;
      readonly scheduler: string | null;
      readonly availableSchedulers: string[];
      readonly recommendation: ReturnType<typeof recommendScheduler>;
      readonly needsChange: boolean | null;
    }> = [];
    for (const name of names) {
      if (/^(loop|ram|zram|dm-)/.test(name)) continue;
      const base = `/sys/block/${name}`;
      try {
        assertSafeSystemPath(`${base}/queue/rotational`, { forWrite: false });
      } catch {
        continue;
      }
      let rotational = 0;
      let scheduler: ReturnType<typeof parseSchedulerFile> = { active: null, available: [] };
      let model = '';
      try {
        rotational = Number.parseInt(await readSys(`${base}/queue/rotational`), 10);
        scheduler = parseSchedulerFile(await readSys(`${base}/queue/scheduler`));
        model = await readSys(`${base}/device/model`).catch(() => '');
      } catch {
        // Skip unreadable device nodes.
      }
      const deviceClass = classifyBlockDevice({ name, rotational, model });
      const recommendation = recommendScheduler(deviceClass, scheduler.available);
      devices.push({
        name,
        deviceClass,
        model: model.trim(),
        rotational: Number(rotational) === 1,
        scheduler: scheduler.active,
        availableSchedulers: scheduler.available,
        recommendation,
        needsChange: Boolean(recommendation.suggested && scheduler.active !== recommendation.suggested),
      });
    }
    return devices.sort((a, b) => a.name.localeCompare(b.name));
  }

  protected computeLatencySamples(
    diskstats: string,
    elapsed: number,
  ): Array<NonNullable<ReturnType<typeof computeIoLatencySnapshot>>> {
    const samples: Array<NonNullable<ReturnType<typeof computeIoLatencySnapshot>>> = [];
    for (const line of diskstats.split('\n')) {
      const current = parseDiskstatsLine(line);
      if (!current || /^(loop|ram|zram)/.test(current.device)) continue;
      const prev = this.diskstatsPrev.get(current.device);
      if (prev && elapsed > 0) {
        const latency = computeIoLatencySnapshot(prev, current, elapsed);
        if (latency) samples.push(latency);
      }
      this.diskstatsPrev.set(current.device, current);
    }
    return samples;
  }

  #storeDiskstatsSample(diskstats: string): void {
    const now = Date.now();
    for (const line of diskstats.split('\n')) {
      const current = parseDiskstatsLine(line);
      if (!current || /^(loop|ram|zram)/.test(current.device)) continue;
      this.diskstatsPrev.set(current.device, current);
    }
    this.diskstatsPrevAt = now;
  }

  async sampleIoLatency(intervalMs: number = 1000) {
    const waitMs = Math.min(Math.max(Number(intervalMs) || 1000, 250), 5000);
    let diskstats = '';
    try {
      diskstats = await readSys('/proc/diskstats');
    } catch {
      return [];
    }
    const hasBaseline = this.diskstatsPrevAt > 0 && this.diskstatsPrev.size > 0;
    if (!hasBaseline) {
      this.#storeDiskstatsSample(diskstats);
      await new Promise(resolve => setTimeout(resolve, waitMs));
      try {
        diskstats = await readSys('/proc/diskstats');
      } catch {
        return [];
      }
    }
    const now = Date.now();
    const elapsed = hasBaseline ? now - this.diskstatsPrevAt : waitMs;
    const samples = this.computeLatencySamples(diskstats, elapsed);
    this.diskstatsPrevAt = now;
    return samples.sort((a, b) => b.utilPercent - a.utilPercent);
  }
  async getFstrimStatus() {
    let isActive = 'unknown';
    try {
      isActive = (await execFileAsync('systemctl', ['is-active', 'fstrim.timer'], { timeout: 5000 })).stdout.trim();
    } catch (error) {
      isActive = isRecord(error) && typeof error.stdout === 'string' ? error.stdout.trim() || 'inactive' : 'inactive';
    }
    return parseFstrimTimerStatus({ isActive: isActive === 'active' });
  }
  async getStorageIntelligence() {
    const timestamp = Date.now();
    const [devices, fstrim, ioLatency] = await Promise.all([
      this.listBlockDevices(),
      this.getFstrimStatus(),
      this.sampleIoLatency(1000),
    ]);

    let fragmentation = null;
    if (await commandAvailable('filefrag')) {
      try {
        const home = os.homedir();
        const output = await commandOutput('filefrag', ['-v', home]);
        fragmentation = { path: home, ...parseFilefragSummary(output) };
      } catch {
        // filefrag often needs root or unsupported fs — skip quietly.
      }
    }

    return {
      timestamp,
      devices,
      fstrim,
      ioLatency,
      fragmentation,
      suboptimalSchedulers: devices.filter(dev => dev.needsChange),
    };
  }
  async listThermalZones() {
    let names: string[] = [];
    try {
      names = (await fs.readdir('/sys/class/thermal')).filter(name => name.startsWith('thermal_zone'));
    } catch {
      return [];
    }
    const zones: Array<{ readonly id: string; readonly type: string; readonly tempMilliC: number; readonly tripMilliC: number }> = [];
    for (const zone of names) {
      const base = `/sys/class/thermal/${zone}`;
      try {
        assertSafeSystemPath(`${base}/temp`, { forWrite: false });
        const [type, temp, trip] = await Promise.all([
          readSys(`${base}/type`).catch(() => 'unknown'),
          readSys(`${base}/temp`).catch(() => ''),
          readSys(`${base}/trip_point_0_temp`).catch(() => ''),
        ]);
        zones.push({
          id: zone,
          type,
          tempMilliC: Number.parseInt(temp, 10),
          tripMilliC: Number.parseInt(trip, 10),
        });
      } catch {
        // Skip unreadable zones.
      }
    }
    return parseThermalZones(zones);
  }
  async getCpuThermalIntelligence({ recordHistory = true, profileKey = null }: {
    readonly recordHistory?: boolean;
    readonly profileKey?: string | null;
  } = {}) {
    const timestamp = Date.now();
    const [rawStats, rawCpu, rawBattery, zones] = await Promise.all([
      this.monitor.getSystemStats(),
      this.monitor.readCpuDetails(),
      this.monitor.readBattery(),
      this.listThermalZones(),
    ]);
    const stats = normalizeMonitorStats(rawStats);
    const cpu = normalizeCpuDetails(rawCpu);
    const battery = normalizeBatteryDetails(rawBattery);
    const onAc = !battery || battery.status !== 'Discharging';
    const tempC = Number(stats?.temp) || pickPrimaryTempC(zones);
    const primaryZone = zones.find(zone => zone.tempC === tempC) ?? zones[0] ?? null;
    const headroom = buildThermalHeadroom({
      tempC,
      tripC: primaryZone?.tripC ?? 95,
    });
    const throttle = detectFrequencyThrottle({
      curFreqKhz: (cpu?.curFreqMhz ?? 0) * 1000,
      maxFreqKhz: (cpu?.maxFreqMhz ?? 0) * 1000,
      cpuPercent: Number(stats?.cpu) || 0,
      tempC,
      tripC: primaryZone?.tripC ?? null,
    });
    const effectiveProfile = profileKey || 'balanced';
    const governorRec = recommendGovernor({
      onAc,
      profileKey: effectiveProfile,
      tempC,
      headroomC: headroom.headroomC,
      throttling: throttle.throttling,
    });
    const eppRec = recommendEpp({
      onAc,
      profileKey: effectiveProfile,
      throttling: throttle.throttling,
    });
    const epp = parseEppState({ current: cpu?.epp, available: cpu?.eppAvailable });

    let sensors: SensorReading[] = [];
    if (await commandAvailable('sensors')) {
      try {
        sensors = parseSensorsText(await commandOutput('sensors', []));
      } catch {
        // lm_sensors optional.
      }
    }

    const history = await this.loadThermalHistory();
    const sample = {
      timestamp,
      tempC,
      cpuPercent: Number(stats?.cpu) || 0,
      freqMhz: cpu?.curFreqMhz ?? null,
      throttling: throttle.throttling,
      throttleReason: throttle.reason,
    };
    const updatedHistory = recordHistory
      ? await this.saveThermalHistory(appendThermalSample(history, sample))
      : history;

    return {
      timestamp,
      tempC,
      cpuPercent: Number(stats?.cpu) || 0,
      zones,
      sensors,
      cpu,
      battery: battery ? { status: battery.status, onAc } : { status: 'Unknown', onAc: true },
      throttle,
      headroom,
      governor: {
        current: cpu?.governor ?? null,
        recommended: governorRec.governor,
        reason: governorRec.reason,
        freqCapMhz: governorRec.freqCapMhz,
        matches: cpu?.governor === governorRec.governor,
      },
      epp: {
        ...epp,
        recommended: eppRec.value,
        reason: eppRec.scenario,
        presets: Object.values(EPP_PRESETS),
      },
      history: updatedHistory,
      sparkline: buildThermalSparkline(updatedHistory),
      correlations: correlateThrottleEvents(updatedHistory),
    };
  }
}
