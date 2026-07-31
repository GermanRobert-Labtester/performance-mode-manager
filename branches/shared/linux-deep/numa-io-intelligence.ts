// NUMA / I/O intelligence — features 72–96, 97–107.
import fs from 'fs/promises';
import path from 'path';
import { cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids, parseKeyValueColon, type FeatureMap, collectMerged } from './helpers.js';
import {
  parseNumactlHardware,
  parseNumastat,
  scoreNumaImbalance,
  parseL3Domains,
  parseBlockSchedulers,
  scanIoUringUsage,
} from './numa-io-pure.js';
import type { BlockSchedulerRow } from './numa-io-pure.js';
export * from './numa-io-pure.js';
import {
  readBlockSchedulerInfo,
  numaTopology,
  numaImbalance,
  autoNumaState,
  l3CacheDomains,
  blockSchedulerCompare,
  ioUringScanner,
  inotifyBudget,
  cgroupMemoryExtension,
} from './numa-io-collectors.js';
export {
  readBlockSchedulerInfo,
  numaTopology,
  numaImbalance,
  autoNumaState,
  l3CacheDomains,
  blockSchedulerCompare,
  ioUringScanner,
  inotifyBudget,
  cgroupMemoryExtension,
} from './numa-io-collectors.js';

export async function collectNumaIoIntelligence() {
  return collectMerged(
    numaTopology,
    numaImbalance,
    autoNumaState,
    l3CacheDomains,
    blockSchedulerCompare,
    ioUringScanner,
    inotifyBudget,
    cgroupMemoryExtension,
  );
}

