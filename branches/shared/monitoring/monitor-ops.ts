// Split ops continuation.
import { MonitorOpsProcess } from './monitor-ops-process.js';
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

export class MonitorOps extends MonitorOpsProcess {
  override async readCpuDetailsUncached(...args: Parameters<MonitorMetricsReader['readCpuDetailsUncached']>): ReturnType<MonitorMetricsReader['readCpuDetailsUncached']> {
    return this.metrics.readCpuDetailsUncached(...args);
  }
  async readMemDetails(...args: Parameters<MonitorMetricsReader['readMemDetails']>): ReturnType<MonitorMetricsReader['readMemDetails']> {
    return this.metrics.readMemDetails(...args);
  }
  async readAllDisks(...args: Parameters<MonitorMetricsReader['readAllDisks']>): ReturnType<MonitorMetricsReader['readAllDisks']> {
    return this.metrics.readAllDisks(...args);
  }
  async readAllDisksUncached(...args: Parameters<MonitorMetricsReader['readAllDisksUncached']>): ReturnType<MonitorMetricsReader['readAllDisksUncached']> {
    return this.metrics.readAllDisksUncached(...args);
  }
  protected async readBatteryDevice(...args: Parameters<MonitorMetricsReader['readBatteryDevice']>): ReturnType<MonitorMetricsReader['readBatteryDevice']> {
    return this.metrics.readBatteryDevice(...args);
  }
  async readBattery(...args: Parameters<MonitorMetricsReader['readBattery']>): ReturnType<MonitorMetricsReader['readBattery']> {
    return this.metrics.readBattery(...args);
  }
  async readSysInfo(...args: Parameters<MonitorMetricsReader['readSysInfo']>): ReturnType<MonitorMetricsReader['readSysInfo']> {
    return this.metrics.readSysInfo(...args);
  }
  async readSysInfoUncached(...args: Parameters<MonitorMetricsReader['readSysInfoUncached']>): ReturnType<MonitorMetricsReader['readSysInfoUncached']> {
    return this.metrics.readSysInfoUncached(...args);
  }
  parsePerCoreCpuLines(...args: Parameters<MonitorMetricsReader['parsePerCoreCpuLines']>): ReturnType<MonitorMetricsReader['parsePerCoreCpuLines']> {
    return this.metrics.parsePerCoreCpuLines(...args);
  }
  async readPerCoreCpuUsage(...args: Parameters<MonitorMetricsReader['readPerCoreCpuUsage']>): ReturnType<MonitorMetricsReader['readPerCoreCpuUsage']> {
    return this.metrics.readPerCoreCpuUsage(...args);
  }
  async readDiskUsage(...args: Parameters<MonitorMetricsReader['readDiskUsage']>): ReturnType<MonitorMetricsReader['readDiskUsage']> {
    return this.metrics.readDiskUsage(...args);
  }
  protected async ifaceIsUp(...args: Parameters<MonitorMetricsReader['ifaceIsUp']>): ReturnType<MonitorMetricsReader['ifaceIsUp']> {
    return this.metrics.ifaceIsUp(...args);
  }
  protected async pickBusiestIface(...args: Parameters<MonitorMetricsReader['pickBusiestIface']>): ReturnType<MonitorMetricsReader['pickBusiestIface']> {
    return this.metrics.pickBusiestIface(...args);
  }
  async findNetInterface(...args: Parameters<MonitorMetricsReader['findNetInterface']>): ReturnType<MonitorMetricsReader['findNetInterface']> {
    return this.metrics.findNetInterface(...args);
  }
  protected async ensureNetInterface(...args: Parameters<MonitorMetricsReader['ensureNetInterface']>): ReturnType<MonitorMetricsReader['ensureNetInterface']> {
    return this.metrics.ensureNetInterface(...args);
  }
  async readNetworkThroughput(...args: Parameters<MonitorMetricsReader['readNetworkThroughput']>): ReturnType<MonitorMetricsReader['readNetworkThroughput']> {
    return this.metrics.readNetworkThroughput(...args);
  }
  async readUptime(...args: Parameters<MonitorMetricsReader['readUptime']>): ReturnType<MonitorMetricsReader['readUptime']> {
    return this.metrics.readUptime(...args);
  }
  async readLoadAverage(...args: Parameters<MonitorMetricsReader['readLoadAverage']>): ReturnType<MonitorMetricsReader['readLoadAverage']> {
    return this.metrics.readLoadAverage(...args);
  }
  parseCpuLine(...args: Parameters<MonitorMetricsReader['parseCpuLine']>): ReturnType<MonitorMetricsReader['parseCpuLine']> {
    return this.metrics.parseCpuLine(...args);
  }
  async readCpuUsage(...args: Parameters<MonitorMetricsReader['readCpuUsage']>): ReturnType<MonitorMetricsReader['readCpuUsage']> {
    return this.metrics.readCpuUsage(...args);
  }
  async readRamUsage(...args: Parameters<MonitorMetricsReader['readRamUsage']>): ReturnType<MonitorMetricsReader['readRamUsage']> {
    return this.metrics.readRamUsage(...args);
  }
  async findTempZone(...args: Parameters<MonitorMetricsReader['findTempZone']>): ReturnType<MonitorMetricsReader['findTempZone']> {
    return this.metrics.findTempZone(...args);
  }
  async readTemperature(...args: Parameters<MonitorMetricsReader['readTemperature']>): ReturnType<MonitorMetricsReader['readTemperature']> {
    return this.metrics.readTemperature(...args);
  }
  async readSupplyPowerMicrowatts(...args: Parameters<MonitorMetricsReader['readSupplyPowerMicrowatts']>): ReturnType<MonitorMetricsReader['readSupplyPowerMicrowatts']> {
    return this.metrics.readSupplyPowerMicrowatts(...args);
  }
  async readPowerFromSupplies(...args: Parameters<MonitorMetricsReader['readPowerFromSupplies']>): ReturnType<MonitorMetricsReader['readPowerFromSupplies']> {
    return this.metrics.readPowerFromSupplies(...args);
  }
  async findRaplEnergyPath(...args: Parameters<MonitorMetricsReader['findRaplEnergyPath']>): ReturnType<MonitorMetricsReader['findRaplEnergyPath']> {
    return this.metrics.findRaplEnergyPath(...args);
  }
  protected async sampleFirstRaplWindow(...args: Parameters<MonitorMetricsReader['sampleFirstRaplWindow']>): ReturnType<MonitorMetricsReader['sampleFirstRaplWindow']> {
    return this.metrics.sampleFirstRaplWindow(...args);
  }
  async sampleRaplPowerWatts(...args: Parameters<MonitorMetricsReader['sampleRaplPowerWatts']>): ReturnType<MonitorMetricsReader['sampleRaplPowerWatts']> {
    return this.metrics.sampleRaplPowerWatts(...args);
  }
  protected async listHwmonEntries(...args: Parameters<MonitorMetricsReader['listHwmonEntries']>): ReturnType<MonitorMetricsReader['listHwmonEntries']> {
    return this.metrics.listHwmonEntries(...args);
  }
  protected async readHwmonPowerInput(...args: Parameters<MonitorMetricsReader['readHwmonPowerInput']>): ReturnType<MonitorMetricsReader['readHwmonPowerInput']> {
    return this.metrics.readHwmonPowerInput(...args);
  }
  async readPowerFromHwmon(...args: Parameters<MonitorMetricsReader['readPowerFromHwmon']>): ReturnType<MonitorMetricsReader['readPowerFromHwmon']> {
    return this.metrics.readPowerFromHwmon(...args);
  }
  async readPowerDraw(...args: Parameters<MonitorMetricsReader['readPowerDraw']>): ReturnType<MonitorMetricsReader['readPowerDraw']> {
    return this.metrics.readPowerDraw(...args);
  }
  async findGpuSource(...args: Parameters<MonitorMetricsReader['findGpuSource']>): ReturnType<MonitorMetricsReader['findGpuSource']> {
    return this.metrics.findGpuSource(...args);
  }
  async readGpuUsage(...args: Parameters<MonitorMetricsReader['readGpuUsage']>): ReturnType<MonitorMetricsReader['readGpuUsage']> {
    return this.metrics.readGpuUsage(...args);
  }
  async findGpuPowerPath(...args: Parameters<MonitorMetricsReader['findGpuPowerPath']>): ReturnType<MonitorMetricsReader['findGpuPowerPath']> {
    return this.metrics.findGpuPowerPath(...args);
  }
  async readGpuPowerWatts(...args: Parameters<MonitorMetricsReader['readGpuPowerWatts']>): ReturnType<MonitorMetricsReader['readGpuPowerWatts']> {
    return this.metrics.readGpuPowerWatts(...args);
  }
  protected async sampleOneGpuEngine(...args: Parameters<MonitorMetricsReader['sampleOneGpuEngine']>): ReturnType<MonitorMetricsReader['sampleOneGpuEngine']> {
    return this.metrics.sampleOneGpuEngine(...args);
  }
  async sampleGpuEngineTimes(...args: Parameters<MonitorMetricsReader['sampleGpuEngineTimes']>): ReturnType<MonitorMetricsReader['sampleGpuEngineTimes']> {
    return this.metrics.sampleGpuEngineTimes(...args);
  }
  async readSwappiness(...args: Parameters<MonitorMetricsReader['readSwappiness']>): ReturnType<MonitorMetricsReader['readSwappiness']> {
    return this.metrics.readSwappiness(...args);
  }
  async readPageCluster(...args: Parameters<MonitorMetricsReader['readPageCluster']>): ReturnType<MonitorMetricsReader['readPageCluster']> {
    return this.metrics.readPageCluster(...args);
  }
}
