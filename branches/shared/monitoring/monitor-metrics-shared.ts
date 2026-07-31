// Shared helpers for monitor metric readers.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import { assertSafeSystemPath, sanitizeProcessCommand } from '../safe-path.js';
import { atIndex } from '../safe-iter.js';
import { internString } from '../perf/index.js';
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

export const DRM_ENGINE_PATTERN = /^drm-engine-(gfx|compute):\s+(\d+)/;

export interface SysInfo {
  hostname?: string | null;
  kernel?: string | null;
  arch?: string | null;
  distro?: string | null;
}

export interface GpuSource {
  nvidia: boolean;
  paths: string[];
}

export async function readSysFile(filePath: string): Promise<string> {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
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

export async function settleReader<T>(reader: () => Promise<T>, fallback: T, label: string): Promise<T> {
  try {
    return await reader();
  } catch (error) {
    logWarn(`${label} reader failed:`, error);
    return fallback;
  }
}

