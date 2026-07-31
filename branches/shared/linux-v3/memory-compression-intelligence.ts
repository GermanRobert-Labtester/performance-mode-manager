// Memory compression intelligence — features 59–68 (zram, zswap, swap, oom_score_adj).
import { cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids, collectMerged } from './helpers.js';
import {
  parseZramctlOutput,
  parseProcSwaps,
  detectZswapZramConflict,
  zramVmTuningRecommendation,
  summarizeZramDevices,
  ZRAM_OPTIMAL_SWAPPINESS,
  ZRAM_OPTIMAL_PAGE_CLUSTER,
} from '../monitoring/memory-intelligence.js';
import type { ZramDevice } from '../monitoring/memory-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  buildOomScoreDashboard,
  buildOomEventTimeline,
  suggestOomProtectionDropin,
  recommendSwappiness,
  detectWorkloadClass,
  classifyOomRiskBand,
} from '../monitoring/memory-management-intelligence.js';
import {
  parseZswapParameters,
  scoreZramEffectiveness,
  parseProcessOomFields,
} from './memory-compression-pure.js';
export * from './memory-compression-pure.js';
import {
  sampleProcessOomRows,
  inspectZramDevices,
  analyzeZramCompression,
  detectZswapZramConflictFeature,
  inspectZswapState,
  inventorySwapLayers,
  adviseSwappiness,
  adviseZramVmTuning,
  inspectOomScoreAdj,
  monitorOomKillTimeline,
  adviseOomProtection,
} from './memory-compression-collectors.js';
export {
  sampleProcessOomRows,
  inspectZramDevices,
  analyzeZramCompression,
  detectZswapZramConflictFeature,
  inspectZswapState,
  inventorySwapLayers,
  adviseSwappiness,
  adviseZramVmTuning,
  inspectOomScoreAdj,
  monitorOomKillTimeline,
  adviseOomProtection,
} from './memory-compression-collectors.js';

export async function collectMemoryCompressionIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    inspectZramDevices,
    analyzeZramCompression,
    detectZswapZramConflictFeature,
    inspectZswapState,
    inventorySwapLayers,
    adviseSwappiness,
    adviseZramVmTuning,
    inspectOomScoreAdj,
    monitorOomKillTimeline,
    adviseOomProtection,
  );
}

