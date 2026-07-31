// Continuation of metric readers (MonitorMetricsReader).
import { MonitorMetricsGpu } from './monitor-metrics-gpu.js';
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
import { internString, topK, uniqueBy } from '../perf/index.js';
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

export class MonitorMetricsReader extends MonitorMetricsGpu {
  async getProcessPower() {
    try {
      const [processes, totalPowerW, totalGpuPowerW] = await Promise.all([
        settleReader(() => this.getProcesses(), [], 'getProcessPower.processes'),
        settleReader(() => this.readPowerDraw(), 0, 'getProcessPower.power'),
        settleReader(() => this.readGpuPowerWatts(), 0, 'getProcessPower.gpuPower'),
      ]);

      const pids = processes.map(p => p.pid).filter(pid => Number.isSafeInteger(pid) && pid > 0);
      const currentSample = await this.sampleGpuEngineTimes(pids);
      const now = Date.now();

      let gpuBusyPercents: Record<string, number> = {};
      if (this.lastGpuProcessSample) {
        const deltaMs = now - this.lastGpuProcessSample.timestamp;
        gpuBusyPercents = computeGpuBusyPercents(this.lastGpuProcessSample.engineNs, currentSample, deltaMs);
      }
      this.lastGpuProcessSample = { engineNs: currentSample, timestamp: now };

      return estimateProcessPower({ processes, gpuBusyPercents, totalPowerW, totalGpuPowerW });
    } catch (error) {
      logWarn('getProcessPower failed:', error);
      return [];
    }
  }

  // Reads /proc/sys/vm/swappiness (0-100). Used by the Tuning layer's
  // TUNABLE_SETTINGS registry to report the current value of the
  // "swappiness" setting, and by Diagnosis's profile-drift and
  // swap-pressure rules.
  async readSwappiness() {
    try {
      const value = parseInt(await readSysFile('/proc/sys/vm/swappiness'), 10);
      return Number.isFinite(value) ? value : null;
    } catch (e) {
      return null;
    }
  }

  async readPageCluster() {
    try {
      const value = parseInt(await readSysFile('/proc/sys/vm/page-cluster'), 10);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

}
