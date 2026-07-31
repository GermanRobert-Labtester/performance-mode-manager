// Memory compression intelligence — features 59–68 (zram, zswap, swap, oom_score_adj).
// Pure + shared decls (async collectors live in memory-compression-intelligence.ts).

import {
  cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids,
} from './helpers.js';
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

export function parseZswapParameters({ enabled, maxPoolPercent, compressor, zpool }: {
  readonly enabled?: string | null;
  readonly maxPoolPercent?: string | null;
  readonly compressor?: string | null;
  readonly zpool?: string | null;
} = {}) {
  return {
    enabled: enabled === 'Y',
    maxPoolPercent: Number.parseInt(maxPoolPercent ?? '', 10),
    compressor: compressor ?? null,
    zpool: zpool ?? null,
  };
}

export function scoreZramEffectiveness(devices: readonly ZramDevice[] = []) {
  const summary = summarizeZramDevices(devices);
  if (!summary) return { level: 'unavailable', avgCompRatio: null, deviceCount: 0 };
  const ratio = summary.avgCompRatio;
  const level = ratio != null && ratio < 1.5 ? 'warning' : ratio != null && ratio >= 2.5 ? 'ok' : 'info';
  return { ...summary, level };
}

export function parseProcessOomFields(statusText: unknown, scoreText: unknown, adjText: unknown) {
  const status = String(statusText ?? '');
  const comm = /^Name:\s+(\S+)/m.exec(status)?.[1] ?? null;
  const rssKb = Number.parseInt(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? '0', 10);
  const oomScore = Number.parseInt(String(scoreText ?? '').trim(), 10);
  const oomScoreAdj = Number.parseInt(String(adjText ?? '').trim(), 10);
  return {
    comm,
    rssMb: Number.isFinite(rssKb) ? Math.round(rssKb / 1024) : null,
    oomScore: Number.isFinite(oomScore) ? oomScore : null,
    oomScoreAdj: Number.isFinite(oomScoreAdj) ? oomScoreAdj : null,
    band: classifyOomRiskBand(oomScore),
  };
}

export async function sampleProcessOomRows({ max = 64 }: { readonly max?: number } = {}) {
  const pids = samplePids(await listProcPids({ max: 512 }), 0.06, 12, max);
  const rows = [];
  for (const pid of pids) {
    const [status, score, adj] = await Promise.all([
      readProcPid(pid, 'status'),
      readProcPid(pid, 'oom_score'),
      readProcPid(pid, 'oom_score_adj'),
    ]);
    const parsed = parseProcessOomFields(status, score, adj);
    if (!Number.isFinite(parsed.oomScore)) continue;
    rows.push({ pid, ...parsed });
  }
  return rows.sort((a, b) => (b.oomScore ?? 0) - (a.oomScore ?? 0));
}

