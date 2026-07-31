// Power deep intelligence — features 79–90 (RAPL, TLP, tuned, wake locks, cpufreq).
import fs from 'fs/promises';
import path from 'path';
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import { POWER_DAEMONS } from '../monitoring/desktop-stability-intelligence.js';
import { parseWakeupSources } from '../monitoring/sleep-state-intelligence.js';
import type { WakeupSourceInput } from '../monitoring/sleep-state-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseRaplCounterPaths,
  estimateRaplWatts,
  detectPowerDaemonConflicts,
  parseSystemdInhibitLines,
  rankWakeupSourcesByCount,
  parseCpufreqGovernorRow,
  RAPL_PREFERRED_PATHS,
} from './power-deep-pure.js';
export * from './power-deep-pure.js';
import {
  findRaplEnergyPaths,
  readCpufreqRows,
  scanWakeupSourceFiles,
  sampleRaplEnergyCounters,
  estimateRaplPackagePower,
  inspectTlpStatus,
  inspectTunedProfile,
  detectPowerDaemonConflictsFeature,
  snapshotCpufreqGovernors,
  inspectCpufreqBoost,
  snapshotEnergyPerformancePref,
  inventoryWakeLocks,
  rankWakeupSourcesFeature,
  powertopAvailability,
  inspectIdleCstates,
} from './power-deep-collectors.js';
export {
  findRaplEnergyPaths,
  readCpufreqRows,
  scanWakeupSourceFiles,
  sampleRaplEnergyCounters,
  estimateRaplPackagePower,
  inspectTlpStatus,
  inspectTunedProfile,
  detectPowerDaemonConflictsFeature,
  snapshotCpufreqGovernors,
  inspectCpufreqBoost,
  snapshotEnergyPerformancePref,
  inventoryWakeLocks,
  rankWakeupSourcesFeature,
  powertopAvailability,
  inspectIdleCstates,
} from './power-deep-collectors.js';

export async function collectPowerDeepIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    sampleRaplEnergyCounters,
    estimateRaplPackagePower,
    inspectTlpStatus,
    inspectTunedProfile,
    detectPowerDaemonConflictsFeature,
    snapshotCpufreqGovernors,
    inspectCpufreqBoost,
    snapshotEnergyPerformancePref,
    inventoryWakeLocks,
    rankWakeupSourcesFeature,
    powertopAvailability,
    inspectIdleCstates,
  );
}

