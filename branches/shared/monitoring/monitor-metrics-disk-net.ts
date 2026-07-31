// Continuation of metric readers (MonitorMetricsDiskNet).
import { MonitorMetricsCpu } from './monitor-metrics-cpu.js';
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
import { internString, topK, uniqueBy, LruCache, registerCache } from '../perf/index.js';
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

export class MonitorMetricsDiskNet extends MonitorMetricsCpu {
  readonly disksCache = registerCache('monitor-metrics:disks', new LruCache<MonitorDisk[]>({ max: 2, ttlMs: 5000, name: 'disks' }));
  // Implemented on MonitorMetricsPower; default keeps base compilable.
  async readSupplyPowerMicrowatts(_basePath: string): Promise<number> { return 0; }

  async readAllDisks() {
    return this.disksCache.getOrSet('all', () => this.readAllDisksUncached());
  }
  async readAllDisksUncached(): Promise<MonitorDisk[]> {
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '--output=source,target,size,used,avail,pcent'], { maxBuffer: 4 * 1024 * 1024 });
      const lines = stdout.trim().split('\n').slice(1); // skip header
      if (!Array.isArray(lines) || lines.length === 0) return [];
      return lines
        .map((line): MonitorDisk | null => {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 6) return null;
          const source = atIndex(parts, 0, '') ?? '';
          const target = atIndex(parts, 1, '') ?? '';
          const size = atIndex(parts, 2, '') ?? '';
          const used = atIndex(parts, 3, '') ?? '';
          const avail = atIndex(parts, 4, '') ?? '';
          // Skip pseudo/virtual filesystems
          if (!source || !target) return null;
          if (isPseudoFilesystem(source, target)) return null;
          const sizeN = parseInt(size, 10);
          const usedN = parseInt(used, 10);
          const availN = parseInt(avail, 10);
          if (!Number.isFinite(sizeN) || sizeN <= 0 || !Number.isFinite(usedN)) return null;
          return {
            source: internString(sanitizeProcessCommand(source, 128)),
            target: internString(sanitizeProcessCommand(target, 256)),
            sizeBytes: sizeN,
            usedBytes: usedN,
            availBytes: Number.isFinite(availN) ? availN : 0,
            usedPercent: Math.min(100, Math.max(0, (usedN / sizeN) * 100))
          };
        })
        .filter((row): row is MonitorDisk => row !== null);
    } catch (e) {
      return [];
    }
  }
  async readBatteryDevice(supply: string): Promise<BatteryDevice | null> {
    const base = `/sys/class/power_supply/${supply}`;
    const readField = async (field: string): Promise<string | null> => {
      try { return await readSysFile(`${base}/${field}`); } catch { return null; }
    };
    const status = await readField('status');
    const capStr = await readField('capacity');
    const energyNow = parseInt(await readField('energy_now') || '0', 10);
    const energyFull = parseInt(await readField('energy_full') || '0', 10);
    const powerUw = await this.readSupplyPowerMicrowatts(base);
    return {
      name: supply,
      status: status || 'Unknown',
      capacity: batteryCapacityFromFields(capStr, energyNow, energyFull),
      energyNow,
      energyFull,
      powerUw,
    };
  }
  async readBattery(): Promise<BatterySnapshot | null> {
    try {
      const supplies = await fs.readdir('/sys/class/power_supply');
      const batteries: BatteryDevice[] = [];
      for (const supply of supplies) {
        if (!supply.startsWith('BAT')) continue;
        const device = await this.readBatteryDevice(supply);
        if (device) batteries.push(device);
      }
      return aggregateBatteryDevices(batteries);
    } catch {
      return null;
    }
  }
  async readTopProcesses(limit: number = 25): Promise<MonitorProcess[]> {
    try {
      const all = await this.sampleProcesses();
      const candidates = [
        ...topK(all, (a, b) => b.cpu - a.cpu, limit),
        ...topK(all, (a, b) => b.rss - a.rss, limit),
        // Lower nice = more favourable scheduling, so ascending nice ranks the
        // highest-priority processes first; CPU breaks ties among the many at 0.
        ...topK(all, (a, b) => a.nice - b.nice || b.cpu - a.cpu, limit)
      ];
      return uniqueBy(candidates, proc => proc.pid);
    } catch (e) {
      return [];
    }
  }
  async readDiskUsage(): Promise<{ readonly usedPercent: number; readonly total: number; readonly used: number } | null> {
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '--output=size,used,avail', '/']);
      const line = stdout.trim().split('\n')[1];
      if (!line) return null;
      const [size, used] = line.trim().split(/\s+/).map(Number);
      if (!size) return null;
      return { usedPercent: Math.min(100, Math.max(0, (used / size) * 100)), total: size, used };
    } catch (e) {
      return null;
    }
  }
  async ifaceIsUp(iface: string): Promise<boolean> {
    const state = await readSysFile(`/sys/class/net/${iface}/operstate`).catch(() => 'unknown');
    return state !== 'down';
  }
  async pickBusiestIface(netContent: string): Promise<string | null> {
    const lines = netContent.split('\n').slice(2);
    let best: string | null = null;
    let bestBytes = -1;
    for (const line of lines) {
      const [ifaceRaw, rest] = line.split(':');
      if (!ifaceRaw || !rest) continue;
      const iface = ifaceRaw.trim();
      if (iface === 'lo' || !iface) continue;
      if (!(await this.ifaceIsUp(iface))) continue;
      const fields = rest.trim().split(/\s+/).map(Number);
      const rxBytes = fields[0] || 0;
      if (rxBytes > bestBytes) {
        bestBytes = rxBytes;
        best = iface;
      }
    }
    return best;
  }
  async findNetInterface(): Promise<string | null> {
    try {
      // Prefer the interface carrying the default route.
      const routeContent = await readSysFile('/proc/net/route');
      const routeIface = defaultRouteIface(routeContent);
      if (routeIface && await this.ifaceIsUp(routeIface)) return routeIface;
      const netContent = await readSysFile('/proc/net/dev');
      return this.pickBusiestIface(netContent);
    } catch {
      return null;
    }
  }
  async ensureNetInterface(): Promise<string | null> {
    const probeTime = Date.now();
    if (this.netInterface !== undefined && probeTime - this.lastNetProbe < 10000) {
      return this.netInterface;
    }
    const selectedInterface = await this.findNetInterface();
    this.lastNetProbe = probeTime;
    if (selectedInterface !== this.netInterface) this.lastNetSample = null;
    this.netInterface = selectedInterface;
    return selectedInterface;
  }
  async readNetworkThroughput(retry: boolean = true): Promise<NetworkThroughput> {
    const iface = await this.ensureNetInterface();
    if (!iface) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    try {
      const counters = parseNetDevLine(await readSysFile('/proc/net/dev'), iface);
      if (!counters) {
        this.netInterface = undefined;
        this.lastNetProbe = 0;
        this.lastNetSample = null;
        return retry ? this.readNetworkThroughput(false) : { rxBytesPerSec: 0, txBytesPerSec: 0 };
      }
      const now = Date.now();
      const previous = this.lastNetSample;
      this.lastNetSample = { ...counters, timestamp: now };
      return throughputFromSamples(previous, { ...counters, timestamp: now });
    } catch {
      return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    }
  }
}
