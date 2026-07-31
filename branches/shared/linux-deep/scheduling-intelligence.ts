// Scheduling subsystem intelligence — features 1–10.
import { cmd, readSys, readProcPid, listProcPids, parseKeyValueColon, makeFeature, samplePids, readKernelConfig, type FeatureMap, collectMerged } from './helpers.js';
import { parseKernelConfigText, detectPreemptionModel } from '../monitoring/kernel-tuning-intelligence.js';
import {
  parseProcStatLine,
  parseProcSched,
  parseSchedstat,
  parseIsolcpus,
  parseCpuAffinity,
  simulateNiceWeight,
  classifySchedulingMix,
  parseRtThrottleLines,
  adviseDeadlineTasks,
  CFS_WEIGHT_TABLE,
} from './scheduling-pure.js';
import type { SchedulingRow } from './scheduling-pure.js';
export * from './scheduling-pure.js';
import {
  inspectSchedulingPolicies,
  monitorRtThrottle,
  adviseDeadlineAdmission,
  checkPreemptRt,
  validateCpuIsolation,
  simulateNiceImpact,
  buildSchedulerSnapshot,
} from './scheduling-collectors.js';
export {
  inspectSchedulingPolicies,
  monitorRtThrottle,
  adviseDeadlineAdmission,
  checkPreemptRt,
  validateCpuIsolation,
  simulateNiceImpact,
  buildSchedulerSnapshot,
} from './scheduling-collectors.js';

export async function collectSchedulingIntelligence() {
  return collectMerged(
    inspectSchedulingPolicies,
    monitorRtThrottle,
    adviseDeadlineAdmission,
    checkPreemptRt,
    validateCpuIsolation,
    simulateNiceImpact,
    buildSchedulerSnapshot,
  );
}

