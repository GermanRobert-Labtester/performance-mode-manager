// Monitoring layer: read-only system observation. Nothing in this file
// mutates host state — see ../tuning/tuning-service.js for that.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import { SAFE_SERVICES } from '../tuning/core-profiles.js';
import { assertSafeSystemPath, sanitizeProcessCommand } from '../safe-path.js';
import { atIndex } from '../safe-iter.js';
import {
  LruCache, registerCache, topK, uniqueBy, internString, onCacheInvalidate, createBoundedPool,
} from '../perf/index.js';
import { computeGpuBusyPercents, estimateProcessPower, type EngineTimeMap } from './process-power-estimate.js';
import { warn as logWarn } from '../log.js';
import type { LruCacheStats } from '../perf/lru-cache.js';
import { parsePsProcessLine } from './monitor-process-parse.js';
import { aggregateBatteryDevices, batteryCapacityFromFields } from './monitor-battery-helpers.js';
import {
  defaultRouteIface,
  isPseudoFilesystem,
  parseNetDevLine,
  throughputFromSamples,
} from './monitor-network-helpers.js';
import {
  firstSamplePowerWatts,
  maxPowerUwFromHwmon,
  powerWattsFromDelta,
  sumDrmEngineNs,
} from './monitor-power-helpers.js';
import {
  REALTIME_NICE,
  type BatteryDevice,
  type BatterySnapshot,
  type CpuDetails,
  type CpuSample,
  type MonitorDisk,
  type MonitorProcess,
  type MonitorServiceRow,
  type NetworkSample,
  type NetworkThroughput,
  type RaplSample,
} from './monitor-service-types.js';
import { MonitorMetricsReader } from './monitor-metrics-reader.js';

export {
  REALTIME_NICE,
  type BatterySnapshot,
  type CpuDetails,
  type CpuSample,
  type MonitorDisk,
  type MonitorProcess,
  type MonitorServiceRow,
};

export const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
// 2s TTL balances freshness against ps cost on busy systems; polls every 2s
// share one sample instead of spawning concurrent process listings.
export const PROCESS_SAMPLE_TTL_MS = 2000;
export const MAX_PROCESS_LINES = 1500;
export const MAX_CACHED_PROCESSES = 400;
export const SERVICES_TTL_MS = 3000;
export const CPU_DETAILS_TTL_MS = 4000;
export const DISKS_TTL_MS = 5000;
export const SYSINFO_TTL_MS = 5 * 60 * 1000;
// Matches /proc/<pid>/fdinfo's documented DRM client accounting fields.
const DRM_ENGINE_PATTERN = /^drm-engine-(gfx|compute):\s+(\d+)/;

/** Mutable process slot used by the sample pool (PERF-01). */
export interface MutableMonitorProcess {
  pid: number;
  user: string;
  priority: number;
  nice: number;
  realtime: boolean;
  cpu: number;
  mem: number;
  rss: number;
  state: string;
  name: string;
  killable: boolean;
}

export interface SysInfo {
  hostname?: string | null;
  kernel?: string | null;
  arch?: string | null;
  distro?: string | null;
}

interface GpuSource {
  nvidia: boolean;
  paths: string[];
}

export function emptyCpuDetails(): CpuDetails {
  return {
    governor: null,
    curFreqMhz: null,
    minFreqMhz: null,
    maxFreqMhz: null,
    turbo: null,
    modelName: null,
    coreCount: null,
    epp: null,
    eppAvailable: [],
  };
}

export async function readSysFile(filePath: string): Promise<string> {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

export async function settleReader<T>(reader: () => Promise<T>, fallback: T, label: string): Promise<T> {
  try {
    return await reader();
  } catch (error) {
    logWarn(`${label} reader failed:`, error);
    return fallback;
  }
}

export class MonitorOpsCore {
  protected readonly metrics = new MonitorMetricsReader();
  protected lastCpuSample: CpuSample | null;
  protected lastCpuPercent: number;
  protected lastPerCoreSample: CpuSample[] | null;
  protected tempZonePath: string | null | undefined;
  protected raplPath: string | null | undefined;
  protected lastRaplSample: RaplSample | null;
  protected lastRaplPower: number;
  protected gpuSource: GpuSource | null | undefined;
  protected gpuPowerPath: string | null | undefined;
  protected lastGpuProcessSample: { readonly engineNs: EngineTimeMap; readonly timestamp: number } | null;
  protected netInterface: string | null | undefined;
  protected lastNetProbe: number;
  protected lastNetSample: NetworkSample | null;
  protected processSampleCache: MonitorProcess[] | null;
  protected processSampleCachedAt: number;
  protected processSampleInflight: Promise<MonitorProcess[]> | null;
  /** Reusable process record slots across sample ticks (PERF-01). */
  protected readonly processPool: ReturnType<typeof createBoundedPool<MutableMonitorProcess>>;
  protected processPoolActive: MutableMonitorProcess[] = [];
  protected readonly servicesCache: LruCache<MonitorServiceRow[]>;
  protected readonly cpuDetailsCache: LruCache<CpuDetails>;
  protected readonly disksCache: LruCache<MonitorDisk[]>;
  protected readonly sysInfoCache: LruCache<Readonly<SysInfo>>;
  protected readonly processesListCache: LruCache<MonitorProcess[]>;
  protected readonly unsubscribeInvalidate: () => boolean;

  constructor() {
    // Stats are read straight from /proc and /sys instead of spawning shell
    // pipelines (`top -bn1` alone cost ~250ms per poll). CPU usage needs two
    // samples, so the previous one is kept between calls; the sensor paths
    // below are discovered once and cached.
    this.lastCpuSample = null;
    this.lastCpuPercent = 0;
    this.lastPerCoreSample = null;
    this.tempZonePath = undefined;   // undefined = not probed, null = unavailable
    this.raplPath = undefined;       // undefined = not probed, null = unavailable
    this.lastRaplSample = null;      // { energyUj, timestamp } for package-power delta
    this.lastRaplPower = 0;
    this.gpuSource = undefined;      // { kind: 'nvidia' } | { kind: 'amd', path } | null
    this.gpuPowerPath = undefined;   // undefined = not probed, null = unavailable
    this.lastGpuProcessSample = null; // { engineNs: {[pid]: number}, timestamp } for per-process GPU busy% deltas
    this.netInterface = undefined;   // undefined = not probed, null = unavailable
    this.lastNetProbe = 0;
    this.lastNetSample = null;       // { rx, tx, timestamp } for throughput deltas
    this.processSampleCache = null;
    this.processSampleCachedAt = 0;
    this.processSampleInflight = null;
    this.processPool = createBoundedPool<MutableMonitorProcess>(
      () => ({
        pid: 0,
        user: '?',
        priority: 0,
        nice: 0,
        realtime: false,
        cpu: 0,
        mem: 0,
        rss: 0,
        state: '?',
        name: '?',
        killable: false,
      }),
      { max: MAX_CACHED_PROCESSES },
    );
    this.processPoolActive = [];

    // Layered LRU caches for semi-static system data (services, disks, CPU).
    this.servicesCache = registerCache('monitor:services', new LruCache<MonitorServiceRow[]>({ max: 2, ttlMs: SERVICES_TTL_MS, name: 'services' }));
    this.cpuDetailsCache = registerCache('monitor:cpu-details', new LruCache<CpuDetails>({ max: 2, ttlMs: CPU_DETAILS_TTL_MS, name: 'cpu-details' }));
    this.disksCache = registerCache('monitor:disks', new LruCache<MonitorDisk[]>({ max: 2, ttlMs: DISKS_TTL_MS, name: 'disks' }));
    this.sysInfoCache = registerCache('monitor:sysinfo', new LruCache<Readonly<SysInfo>>({ max: 2, ttlMs: SYSINFO_TTL_MS, name: 'sysinfo' }));
    this.processesListCache = registerCache('monitor:processes-list', new LruCache<MonitorProcess[]>({ max: 2, ttlMs: PROCESS_SAMPLE_TTL_MS, name: 'processes-list' }));

    this.unsubscribeInvalidate = onCacheInvalidate((scope) => {
      if (scope === '*' || scope === 'processes' || scope === 'services' || scope === 'system') {
        this.invalidate(scope);
      }
    });
  }
  clearProcessCache(): void {
    this.processSampleCache = null;
    this.processSampleCachedAt = 0;
    this.processSampleInflight = null;
  }
  async readCpuDetailsUncached(): Promise<CpuDetails> {
    return this.metrics.readCpuDetailsUncached();
  }
  invalidate(scope: string = '*'): void {
    if (scope === '*' || scope === 'processes') {
      this.clearProcessCache();
      this.processesListCache.clear();
    }
    if (scope === '*' || scope === 'services') this.servicesCache.clear();
    if (scope === '*' || scope === 'system') {
      this.cpuDetailsCache.clear();
      this.disksCache.clear();
      // sysinfo is very static — only wipe on full invalidation
      if (scope === '*') this.sysInfoCache.clear();
    }
  }
  getCacheStats(): Record<string, LruCacheStats | number | null> {
    return {
      services: this.servicesCache.stats(),
      cpuDetails: this.cpuDetailsCache.stats(),
      disks: this.disksCache.stats(),
      sysInfo: this.sysInfoCache.stats(),
      processesList: this.processesListCache.stats(),
      processSampleAgeMs: this.processSampleCachedAt
        ? Date.now() - this.processSampleCachedAt
        : null
    };
  }
  async getServices() {
    return this.servicesCache.getOrSet('all', () => this.readServices());
  }
  async readServices(): Promise<MonitorServiceRow[]> {
    // list-unit-files includes installed-but-unloaded services, unlike
    // list-units. That makes inactive services visible and startable in the UI.
    const { stdout: filesOut } = await execFileAsync('systemctl', [
      'list-unit-files', '--type=service', '--no-pager', '--no-legend'
    ], { maxBuffer: 4 * 1024 * 1024 });
    const units = filesOut.trim().split('\n')
      .map(line => {
        const parts = line.trim().split(/\s+/);
        return atIndex(parts, 0, '') ?? '';
      })
      .filter((unit): unit is string => unit.endsWith('.service'))
      .filter(unit => SAFE_SERVICE_NAMES.has(unit.slice(0, -'.service'.length)));
    if (units.length === 0) return [];

    const { stdout: showOut } = await execFileAsync('systemctl', [
      'show', '--no-pager', '--property=Id,Description,ActiveState,SubState', ...units
    ], { maxBuffer: 4 * 1024 * 1024 });
    return showOut.trim().split(/\n\s*\n/).map(block => {
      if (!block || typeof block !== 'string') return null;
      const properties = Object.fromEntries(block.split('\n').map(line => {
        const separator = line.indexOf('=');
        return separator < 0 ? [line, ''] : [line.slice(0, separator), line.slice(separator + 1)];
      }));
      const name = properties.Id?.replace(/\.service$/, '');
      if (!name || !SAFE_SERVICE_NAMES.has(name)) return null;
      return {
        name: internString(name),
        description: properties.Description || name,
        active: properties.ActiveState === 'active' && properties.SubState === 'running',
        safe: SAFE_SERVICES[name]?.safe ?? true,
      };
    }).filter((row): row is MonitorServiceRow => row !== null);
  }
  async readCpuDetails() {
    // Memoize for a few seconds — governor/freq don't need sub-second refresh.
    return this.cpuDetailsCache.getOrSet('cpu0', () => this.readCpuDetailsUncached());
  }
}
