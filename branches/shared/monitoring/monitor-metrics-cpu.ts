// CPU / memory / thermal metric readers.
import {
  DRM_ENGINE_PATTERN,
  emptyCpuDetails,
  readSysFile,
  settleReader,
  type GpuSource,
  type SysInfo,
} from './monitor-metrics-shared.js';
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import { assertSafeSystemPath, sanitizeProcessCommand } from '../safe-path.js';
import { atIndex } from '../safe-iter.js';
import { internString, LruCache, registerCache } from '../perf/index.js';
import { computeGpuBusyPercents, estimateProcessPower, type EngineTimeMap } from './process-power-estimate.js';
import { warn as logWarn } from '../log.js';
import {
  firstSamplePowerWatts,
  maxPowerUwFromHwmon,
  powerWattsFromDelta,
  sumDrmEngineNs,
} from './monitor-power-helpers.js';
import {
  defaultRouteIface,
  isPseudoFilesystem,
  parseNetDevLine,
  throughputFromSamples,
} from './monitor-network-helpers.js';
import { aggregateBatteryDevices, batteryCapacityFromFields } from './monitor-battery-helpers.js';
import type {
  BatteryDevice,
  BatterySnapshot,
  CpuDetails,
  CpuSample,
  MonitorDisk,
  MonitorProcess,
  NetworkSample,
  NetworkThroughput,
  RaplSample,
} from './monitor-service-types.js';

export class MonitorMetricsCpu {
  readonly sysInfoCache = registerCache('monitor-metrics:sysinfo', new LruCache<Readonly<SysInfo>>({ max: 2, ttlMs: 5 * 60 * 1000, name: 'sysinfo' }));
  // Hook for process sampling; ops layer overrides via composition or subclassing.
  async sampleProcesses(): Promise<MonitorProcess[]> { return []; }
  async getProcesses(): Promise<MonitorProcess[]> { return this.sampleProcesses(); }

  lastCpuSample: CpuSample | null = null;
  lastCpuPercent = 0;
  lastPerCoreSample: CpuSample[] | null = null;
  tempZonePath: string | null | undefined = undefined;
  raplPath: string | null | undefined = undefined;
  lastRaplSample: RaplSample | null = null;
  lastRaplPower = 0;
  gpuSource: GpuSource | null | undefined = undefined;
  gpuPowerPath: string | null | undefined = undefined;
  lastGpuProcessSample: { readonly engineNs: EngineTimeMap; readonly timestamp: number } | null = null;
  netInterface: string | null | undefined = undefined;
  lastNetProbe = 0;
  lastNetSample: NetworkSample | null = null;

  async readCpuDetailsUncached(): Promise<CpuDetails> {
    const result = emptyCpuDetails();
    try {
      // Batch cpufreq reads in parallel to cut serial sysfs latency.
      const [governor, curStr, minStr, maxStr, noTurboStr, boostStr, eppStr, eppAvailStr] = await Promise.all([
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_min_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/intel_pstate/no_turbo').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpufreq/boost').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference_available').catch(() => null),
      ]);
      if (governor) result.governor = internString(governor);
      const cur = parseInt(curStr || '', 10);
      const min = parseInt(minStr || '', 10);
      const max = parseInt(maxStr || '', 10);
      if (cur > 0) result.curFreqMhz = Math.round(cur / 1000);
      if (min > 0) result.minFreqMhz = Math.round(min / 1000);
      if (max > 0) result.maxFreqMhz = Math.round(max / 1000);
      if (noTurboStr != null) {
        result.turbo = parseInt(noTurboStr, 10) === 0;
      } else if (boostStr != null) {
        result.turbo = parseInt(boostStr, 10) === 1;
      }
      if (eppStr) result.epp = internString(eppStr);
      if (eppAvailStr) {
        result.eppAvailable = eppAvailStr.trim().split(/\s+/).filter(Boolean);
      }

      // CPU model and core count come from os.cpus(), NOT from parsing
      // /proc/cpuinfo.
      //
      // procfs files report st_size = 0 because their contents are generated on
      // read, and under Electron a read of one stops after the first 4KB page.
      // /proc/stat and /proc/meminfo are small enough to survive that, but
      // /proc/cpuinfo is ~19KB on a 12-thread machine, so parsing it there
      // counted only the first 2 processors and reported a 12-thread CPU as
      // having 2 cores. os.cpus() is the supported API and is correct in both
      // Node and Electron.
      const cpus = os.cpus();
      if (cpus.length > 0) {
        result.coreCount = cpus.length;
        result.modelName = cpus[0].model?.trim() || null;
      }
    } catch (e) { /* outer guard */ }
    return result;
  }
  async readMemDetails(): Promise<{
    readonly total: number;
    readonly free: number;
    readonly available: number;
    readonly buffers: number;
    readonly cached: number;
    readonly used: number;
    readonly swapTotal: number;
    readonly swapFree: number;
    readonly swapUsed: number;
  } | null> {
    try {
      const meminfo = await readSysFile('/proc/meminfo');
      const parseKb = (key: string): number => {
        const m = new RegExp(`${key}:\\s+(\\d+)`).exec(meminfo);
        return m ? parseInt(m[1], 10) * 1024 : 0;
      };
      const total     = parseKb('MemTotal');
      const free      = parseKb('MemFree');
      const available = parseKb('MemAvailable');
      const buffers   = parseKb('Buffers');
      const cached    = parseKb('Cached') + parseKb('SReclaimable') - parseKb('Shmem');
      const used      = total - free - buffers - Math.max(0, cached);
      const swapTotal = parseKb('SwapTotal');
      const swapFree  = parseKb('SwapFree');
      const swapUsed  = swapTotal - swapFree;
      return { total, free, available, buffers, cached: Math.max(0, cached), used: Math.max(0, used), swapTotal, swapFree, swapUsed };
    } catch (e) {
      return null;
    }
  }
  async readSysInfo() {
    return this.sysInfoCache.getOrSet('static', () => this.readSysInfoUncached());
  }
  async readSysInfoUncached(): Promise<Readonly<SysInfo>> {
    const result: SysInfo = { hostname: null, kernel: null, arch: null, distro: null };
    // Parallel uname/hostname probes.
    const [hostnameR, kernelR, archR, osReleaseR] = await Promise.allSettled([
      execFileAsync('hostname', []),
      execFileAsync('uname', ['-r']),
      execFileAsync('uname', ['-m']),
      readSysFile('/etc/os-release')
    ]);
    if (hostnameR.status === 'fulfilled') result.hostname = hostnameR.value.stdout.trim();
    if (kernelR.status === 'fulfilled') result.kernel = kernelR.value.stdout.trim();
    if (archR.status === 'fulfilled') result.arch = archR.value.stdout.trim();
    if (osReleaseR.status === 'fulfilled') {
      const prettyName = /PRETTY_NAME="?([^"\n]+)"?/.exec(osReleaseR.value);
      if (prettyName) result.distro = prettyName[1].trim();
    }
    return Object.freeze(result);
  }
  parsePerCoreCpuLines(statContent: string): CpuSample[] {
    const lines = statContent.split('\n').filter(l => /^cpu\d+ /.test(l));
    return lines.map(line => {
      const fields = line.trim().split(/\s+/).slice(1).map(Number);
      const idle = fields[3] + (fields[4] || 0);
      const total = fields.reduce((a, b) => a + (b || 0), 0);
      return { idle, total };
    });
  }
  async readPerCoreCpuUsage() {
    try {
      const statContent = await readSysFile('/proc/stat');
      const current = this.parsePerCoreCpuLines(statContent);
      const previous = this.lastPerCoreSample;
      this.lastPerCoreSample = current;

      if (!previous || previous.length !== current.length) {
        return current.map(() => 0);
      }
      return current.map((curr, i) => {
        const prev = previous[i];
        const totalDelta = curr.total - prev.total;
        if (totalDelta <= 0) return 0;
        const idleDelta = curr.idle - prev.idle;
        return Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100));
      });
    } catch (e) {
      return [];
    }
  }
  async readUptime() {
    try {
      const content = await readSysFile('/proc/uptime');
      return parseFloat(content.split(' ')[0]) || 0;
    } catch (e) {
      return 0;
    }
  }
  async readLoadAverage() {
    try {
      const content = await readSysFile('/proc/loadavg');
      const [one, five, fifteen] = content.split(' ').slice(0, 3).map(Number);
      return { one: one || 0, five: five || 0, fifteen: fifteen || 0 };
    } catch (e) {
      return { one: 0, five: 0, fifteen: 0 };
    }
  }
  parseCpuLine(statContent: string): CpuSample {
    // "cpu  user nice system idle iowait irq softirq steal ..."
    const fields = statContent.split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const idle = fields[3] + (fields[4] || 0); // idle + iowait
    const total = fields.reduce((a, b) => a + (b || 0), 0);
    return { idle, total };
  }
  async readCpuUsage() {
    try {
      let current = this.parseCpuLine(await readSysFile('/proc/stat'));
      let previous = this.lastCpuSample;
      if (!previous) {
        // First call ever: take a short second sample so we can return a real
        // number instead of 0.
        previous = current;
        await new Promise(r => setTimeout(r, 150));
        current = this.parseCpuLine(await readSysFile('/proc/stat'));
      } else if (current.total <= previous.total) {
        // Called again before any jiffies elapsed — reuse the last reading
        // rather than blocking.
        return this.lastCpuPercent ?? 0;
      }
      this.lastCpuSample = current;
      const totalDelta = current.total - previous.total;
      if (totalDelta <= 0) return this.lastCpuPercent ?? 0;
      const idleDelta = current.idle - previous.idle;
      this.lastCpuPercent = Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100));
      return this.lastCpuPercent;
    } catch (e) {
      return 0;
    }
  }
  async readRamUsage() {
    try {
      const meminfo = await readSysFile('/proc/meminfo');
      const total = parseInt(/MemTotal:\s+(\d+)/.exec(meminfo)?.[1] ?? '', 10);
      const available = parseInt(/MemAvailable:\s+(\d+)/.exec(meminfo)?.[1] ?? '', 10);
      if (!total || Number.isNaN(available)) return 0;
      return Math.min(100, Math.max(0, (1 - available / total) * 100));
    } catch (e) {
      return 0;
    }
  }
  async findTempZone() {
    // Prefer the CPU package sensor; fall back to the hottest zone so we never
    // report a meaningless ambient sensor as "CPU temp".
    try {
      const zones = (await fs.readdir('/sys/class/thermal'))
        .filter(z => z.startsWith('thermal_zone'));
      let best: string | null = null;
      let hottest: { readonly path: string; readonly temp: number } | null = null;
      for (const zone of zones) {
        const base = `/sys/class/thermal/${zone}`;
        try {
          const type = (await readSysFile(`${base}/type`)).toLowerCase();
          const temp = parseInt(await readSysFile(`${base}/temp`), 10);
          if (Number.isNaN(temp) || temp <= 0) continue;
          if (type.includes('pkg') || type.includes('cpu') || type.includes('tctl')) {
            best = `${base}/temp`;
            break;
          }
          if (!hottest || temp > hottest.temp) hottest = { path: `${base}/temp`, temp };
        } catch (e) { /* unreadable zone; skip */ }
      }
      return best || hottest?.path || null;
    } catch (e) {
      return null;
    }
  }
  async readTemperature() {
    if (this.tempZonePath === undefined) {
      this.tempZonePath = await this.findTempZone();
    }
    if (!this.tempZonePath) return 0;
    try {
      return parseInt(await readSysFile(this.tempZonePath), 10) / 1000;
    } catch (e) {
      // Sensor vanished (suspend/driver reload) — re-probe on the next call
      // instead of reporting 0 for the rest of the session.
      this.tempZonePath = undefined;
      return 0;
    }
  }
}
