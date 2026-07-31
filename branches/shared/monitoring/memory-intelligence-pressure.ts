// Memory pressure and swap conflict helpers.
import {
  ZRAM_OPTIMAL_SWAPPINESS,
  ZRAM_OPTIMAL_PAGE_CLUSTER,
  PSI_SOME_WARN,
  PSI_SOME_CRITICAL,
  PSI_FULL_WARN,
  PSI_FULL_CRITICAL,
  type SwapEntry,
  type ZramDevice,
  type MemoryPsi,
  type PsiEntry,
} from './memory-intelligence.js';


type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function detectZswapZramConflict({
  zramActive,
  zswapEnabled,
  swapEntries = [],
}: {
  zramActive?: boolean;
  zswapEnabled?: boolean;
  swapEntries?: readonly Pick<SwapEntry, 'isZram'>[];
}) {
  const hasZramSwap = zramActive || swapEntries.some(entry => entry?.isZram);
  if (!hasZramSwap || !zswapEnabled) {
    return { conflict: false, hasZramSwap, zswapEnabled: !!zswapEnabled };
  }
  return {
    conflict: true,
    hasZramSwap: true,
    zswapEnabled: true,
    recommendation: 'disable-zswap',
    detail: 'zram and zswap are both active — they compete as swap layers and usually hurt latency.',
  };
}

export function recommendZramAlgorithm({
  algorithm,
  cpuConstrained = false,
}: { algorithm?: unknown; cpuConstrained?: boolean }) {
  const current = String(algorithm ?? '').toLowerCase();
  if (!current) return null;
  if (cpuConstrained && current === 'zstd') {
    return {
      current,
      suggested: 'lzo',
      reason: 'lzo trades compression ratio for lower CPU cost on constrained CPUs.',
    };
  }
  if (!cpuConstrained && (current === 'lzo' || current === 'lzo-rle')) {
    return {
      current,
      suggested: 'zstd',
      reason: 'zstd improves compression ratio when CPU headroom is available.',
    };
  }
  return { current, suggested: null, reason: 'Algorithm matches the current workload profile.' };
}

export function zramVmTuningRecommendation({
  zramActive,
  swappiness,
  pageCluster,
}: { zramActive?: boolean; swappiness?: unknown; pageCluster?: unknown }) {
  if (!zramActive) return null;
  const issues: Array<{
    key: 'swappiness' | 'pageCluster';
    current: number;
    recommended: number;
    reason: string;
  }> = [];
  if (typeof swappiness === 'number' && swappiness !== ZRAM_OPTIMAL_SWAPPINESS) {
    issues.push({
      key: 'swappiness',
      current: swappiness,
      recommended: ZRAM_OPTIMAL_SWAPPINESS,
      reason: 'zram setups typically use vm.swappiness=180 so the kernel prefers compressed swap.',
    });
  }
  if (typeof pageCluster === 'number' && pageCluster !== ZRAM_OPTIMAL_PAGE_CLUSTER) {
    issues.push({
      key: 'pageCluster',
      current: pageCluster,
      recommended: ZRAM_OPTIMAL_PAGE_CLUSTER,
      reason: 'vm.page-cluster=0 avoids read-ahead bursts that add latency on zram swap-in.',
    });
  }
  return issues.length ? { issues } : null;
}

export type MemoryPressureLevel = 'unknown' | 'ok' | 'warning' | 'critical';

export function classifyMemoryPressure(psi: MemoryPsi | null | undefined) {
  const some10 = psi?.some?.avg10;
  const full10 = psi?.full?.avg10;
  if (!Number.isFinite(some10) && !Number.isFinite(full10)) {
    return { level: 'unknown', suggestions: [] };
  }
  const suggestions: string[] = [];
  let level: MemoryPressureLevel = 'ok';
  if (typeof full10 === 'number' && Number.isFinite(full10) && full10 >= PSI_FULL_CRITICAL) {
    level = 'critical';
    suggestions.push('Suspend heavy containers or close memory-hungry apps immediately.');
    suggestions.push('Consider clearing page cache if safe (Diagnostics may offer a fix).');
  } else if (typeof some10 === 'number' && Number.isFinite(some10) && some10 >= PSI_SOME_CRITICAL) {
    level = 'critical';
    suggestions.push('Memory pressure is building — free RAM before the OOM killer intervenes.');
  } else if (typeof full10 === 'number' && Number.isFinite(full10) && full10 >= PSI_FULL_WARN) {
    level = 'warning';
    suggestions.push('Sustained memory stall detected — review swap and zram sizing.');
  } else if (typeof some10 === 'number' && Number.isFinite(some10) && some10 >= PSI_SOME_WARN) {
    level = 'warning';
    suggestions.push('Early memory pressure — close unused tabs/apps or increase zram size.');
  }
  return { level, some10, full10, suggestions };
}

export function summarizeZramDevices(devices: readonly ZramDevice[] | null | undefined) {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const totals = devices.reduce((acc, dev) => {
    acc.dataBytes += dev.dataBytes ?? 0;
    acc.comprBytes += dev.comprBytes ?? 0;
    acc.savedBytes += dev.memorySavedBytes ?? 0;
    if (Number.isFinite(dev.compRatio)) {
      acc.ratioSum += dev.compRatio;
      acc.ratioCount += 1;
    }
    return acc;
  }, { dataBytes: 0, comprBytes: 0, savedBytes: 0, ratioSum: 0, ratioCount: 0 });
  return {
    deviceCount: devices.length,
    avgCompRatio: totals.ratioCount ? totals.ratioSum / totals.ratioCount : null,
    totalDataBytes: totals.dataBytes,
    totalComprBytes: totals.comprBytes,
    totalSavedBytes: totals.savedBytes,
  };
}
