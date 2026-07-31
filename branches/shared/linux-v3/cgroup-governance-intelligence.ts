// Cgroup governance intelligence — features 69–78 (cgroup v2, systemd slices, PSI).
import fs from 'fs/promises';
import path from 'path';
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import {
  parsePressureFile,
  summarizeResourcePsi,
  buildSystemPsiSummary,
  SLICE_CGROUP_PATHS,
} from '../monitoring/psi-intelligence.js';
import {
  detectContainerThrottle,
} from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseCgroupControllers,
  summarizeCgroupHierarchy,
  parseSliceMemoryCap,
  parseOomGroupPolicy,
  parseMemoryEvents,
} from './cgroup-governance-pure.js';
export * from './cgroup-governance-pure.js';
import {
  listCgroupChildren,
  readSliceRow,
  mapCgroupV2Hierarchy,
  auditCgroupControllers,
  inventorySystemdSlices,
  auditSliceMemoryCaps,
  monitorPsiMemory,
  monitorPsiCpu,
  monitorPsiIo,
  detectCgroupCpuThrottle,
  auditOomGroupPolicy,
  monitorMemoryHighBreaches,
} from './cgroup-governance-collectors.js';
export {
  listCgroupChildren,
  readSliceRow,
  mapCgroupV2Hierarchy,
  auditCgroupControllers,
  inventorySystemdSlices,
  auditSliceMemoryCaps,
  monitorPsiMemory,
  monitorPsiCpu,
  monitorPsiIo,
  detectCgroupCpuThrottle,
  auditOomGroupPolicy,
  monitorMemoryHighBreaches,
} from './cgroup-governance-collectors.js';

export async function collectCgroupGovernanceIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    mapCgroupV2Hierarchy,
    auditCgroupControllers,
    inventorySystemdSlices,
    auditSliceMemoryCaps,
    monitorPsiMemory,
    monitorPsiCpu,
    monitorPsiIo,
    detectCgroupCpuThrottle,
    auditOomGroupPolicy,
    monitorMemoryHighBreaches,
  );
}

