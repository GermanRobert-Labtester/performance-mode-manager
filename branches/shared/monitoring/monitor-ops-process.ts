// Process sampling and aggregate stats for MonitorOps.
import {
  MonitorOpsCore,
  emptyCpuDetails,
  settleReader,
  MAX_CACHED_PROCESSES,
  MAX_PROCESS_LINES,
  PROCESS_SAMPLE_TTL_MS,
  type MutableMonitorProcess,
} from './monitor-ops-core.js';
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

export class MonitorOpsProcess extends MonitorOpsCore {
  async sampleProcesses(): Promise<MonitorProcess[]> {
    const now = Date.now();
    if (this.processSampleCache && now - this.processSampleCachedAt < PROCESS_SAMPLE_TTL_MS) {
      return this.processSampleCache;
    }
    if (this.processSampleInflight) return this.processSampleInflight;

    this.processSampleInflight = this.readProcessSample()
      .then(sample => {
        // Cap retained sample size so a pathological host cannot pin multi-MB
        // process tables in the renderer process indefinitely.
        const next = Array.isArray(sample)
          ? sample.slice(0, MAX_CACHED_PROCESSES)
          : [];
        // Only recycle previous slots after the cache no longer points at them.
        this.recycleProcessSlotsExcept(next);
        this.processSampleCache = next;
        this.processSampleCachedAt = Date.now();
        return this.processSampleCache;
      })
      .catch(error => {
        // Drop any slots acquired for the failed sample (and the previous
        // cache — original behaviour clears the sample on error).
        this.recycleProcessSlotsExcept([]);
        this.processSampleCache = null;
        this.processSampleCachedAt = 0;
        throw error;
      })
      .finally(() => {
        this.processSampleInflight = null;
      });
    return this.processSampleInflight;
  }
  override clearProcessCache(): void {
    this.recycleProcessSlotsExcept([]);
    this.processSampleCache = null;
    this.processSampleCachedAt = 0;
    this.processSampleInflight = null;
  }
  async readProcessSample(): Promise<MonitorProcess[]> {
    const { stdout } = await execFileAsync('ps', [
      '-eo', 'pid,user,pri,ni,pcpu,pmem,rss,stat,args', '--no-headers'
    ], { maxBuffer: 4 * 1024 * 1024 });

    // Parse line-by-line; cap line count so pathological tables cannot exhaust memory.
    // Slots stay live until sampleProcesses() swaps the cache (PERF-01 pooling).
    const processes: MonitorProcess[] = [];
    const acquired: MutableMonitorProcess[] = [];
    let lines = 0;
    for (const line of stdout.split('\n')) {
      if (lines >= MAX_PROCESS_LINES) break;
      if (!line.trim()) continue;
      lines += 1;
      const parsed = parsePsProcessLine(line);
      if (!parsed) continue;
      const slot = this.processPool.acquire();
      Object.assign(slot, parsed);
      acquired.push(slot);
      processes.push(slot);
      if (processes.length >= MAX_CACHED_PROCESSES) break;
    }
    this.processPoolActive.push(...acquired);
    return processes;
  }

  async readTopProcesses(limit: number = 25): Promise<MonitorProcess[]> {
    try {
      const all = await this.sampleProcesses();
      const candidates = [
        ...topK(all, (a, b) => b.cpu - a.cpu, limit),
        ...topK(all, (a, b) => b.rss - a.rss, limit),
        ...topK(all, (a, b) => a.nice - b.nice || b.cpu - a.cpu, limit),
      ];
      return uniqueBy(candidates, proc => proc.pid);
    } catch {
      return [];
    }
  }


  async getProcessPower() {
    try {
      const [processes, totalPowerW, totalGpuPowerW] = await Promise.all([
        settleReader(() => this.sampleProcesses(), [], 'getProcessPower.processes'),
        settleReader(() => this.metrics.readPowerDraw(), 0, 'getProcessPower.power'),
        settleReader(() => this.metrics.readGpuPowerWatts(), 0, 'getProcessPower.gpuPower'),
      ]);
      const pids = processes.map(p => p.pid).filter(pid => Number.isSafeInteger(pid) && pid > 0);
      const currentSample = await this.metrics.sampleGpuEngineTimes(pids);
      const now = Date.now();
      let gpuBusyPercents: Record<string, number> = {};
      if (this.metrics.lastGpuProcessSample) {
        const deltaMs = now - this.metrics.lastGpuProcessSample.timestamp;
        gpuBusyPercents = computeGpuBusyPercents(this.metrics.lastGpuProcessSample.engineNs, currentSample, deltaMs);
      }
      this.metrics.lastGpuProcessSample = { engineNs: currentSample, timestamp: now };
      return estimateProcessPower({ processes, gpuBusyPercents, totalPowerW, totalGpuPowerW });
    } catch (error) {
      logWarn('getProcessPower failed:', error);
      return [];
    }
  }

  async getProcesses() {
    try {
      return await this.processesListCache.getOrSet('top50', async () => {
        const all = await this.sampleProcesses();
        // Early filter then top-K by CPU — avoids sorting the full table.
        const interesting = [];
        for (const p of all) {
          if (p.cpu > 0.1 || p.rss > 10 * 1024 * 1024) interesting.push(p);
        }
        return topK(interesting, (a, b) => b.cpu - a.cpu, 50);
      });
    } catch (e) {
      logWarn('Error getting processes:', e);
      return [];
    }
  }
  async getSystemStats() {
    try {
      const [cpu, ram, gpu, power, temp] = await Promise.all([
        settleReader(() => this.metrics.readCpuUsage(), 0, 'getSystemStats.cpu'),
        settleReader(() => this.metrics.readRamUsage(), 0, 'getSystemStats.ram'),
        settleReader(() => this.metrics.readGpuUsage(), 0, 'getSystemStats.gpu'),
        settleReader(() => this.metrics.readPowerDraw(), 0, 'getSystemStats.power'),
        settleReader(() => this.metrics.readTemperature(), 0, 'getSystemStats.temperature'),
      ]);
      return {
        cpu: Number.isFinite(cpu) ? cpu : 0,
        ram: Number.isFinite(ram) ? ram : 0,
        gpu: Number.isFinite(gpu) ? gpu : 0,
        power: Number.isFinite(power) ? power : 0,
        temp: Number.isFinite(temp) ? temp : 0,
        timestamp: Date.now()
      };
    } catch (error) {
      logWarn('getSystemStats failed:', error);
      return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
    }
  }
  async getExtendedStats() {
    try {
      const [perCoreCpu, network, uptime, loadAvg,
             cpuDetails, memDetails, allDisks, battery, topProcesses, sysInfo] = await Promise.all([
        settleReader(() => this.metrics.readPerCoreCpuUsage(), [], 'getExtendedStats.perCoreCpu'),
        settleReader(() => this.metrics.readNetworkThroughput(), { rxBytesPerSec: 0, txBytesPerSec: 0 }, 'getExtendedStats.network'),
        settleReader(() => this.metrics.readUptime(), 0, 'getExtendedStats.uptime'),
        settleReader(() => this.metrics.readLoadAverage(), { one: 0, five: 0, fifteen: 0 }, 'getExtendedStats.loadAverage'),
        settleReader(() => this.readCpuDetails(), emptyCpuDetails(), 'getExtendedStats.cpuDetails'),
        settleReader(() => this.metrics.readMemDetails(), null, 'getExtendedStats.memory'),
        settleReader(() => this.metrics.readAllDisks(), [], 'getExtendedStats.disks'),
        settleReader(() => this.metrics.readBattery(), null, 'getExtendedStats.battery'),
        settleReader(() => this.readTopProcesses(), [], 'getExtendedStats.processes'),
        settleReader(() => this.metrics.readSysInfo(), {}, 'getExtendedStats.systemInfo'),
      ]);

      const disks = allDisks as MonitorDisk[];
      const rootDisk = disks.find((entry: MonitorDisk) => entry.target === '/');
      let disk = null;
      if (rootDisk) {
        disk = {
          usedPercent: rootDisk.usedPercent,
          total: rootDisk.sizeBytes,
          used: rootDisk.usedBytes
        };
      } else {
        try {
          disk = await this.metrics.readDiskUsage();
        } catch (error) {
          logWarn('Root disk fallback failed:', error);
          disk = null;
        }
      }
      return {
        perCoreCpu,
        disk,
        network,
        uptime: Number.isFinite(uptime) ? uptime : 0,
        loadAvg,
        cpuDetails,
        memDetails,
        allDisks: disks,
        battery,
        topProcesses,
        sysInfo,
        timestamp: Date.now()
      };
    } catch (error) {
      logWarn('getExtendedStats failed:', error);
      return {
        perCoreCpu: [],
        disk: null,
        network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
        uptime: 0,
        loadAvg: { one: 0, five: 0, fifteen: 0 },
        cpuDetails: {},
        memDetails: null,
        allDisks: [],
        battery: null,
        topProcesses: [],
        sysInfo: {},
        timestamp: Date.now()
      };
    }
  }
  protected recycleProcessSlotsExcept(keep: readonly MonitorProcess[]): void {
    const keepSet = new Set(keep);
    const nextActive: MutableMonitorProcess[] = [];
    for (const slot of this.processPoolActive) {
      if (keepSet.has(slot)) nextActive.push(slot);
      else this.processPool.release(slot);
    }
    this.processPoolActive = nextActive;
  }

}
