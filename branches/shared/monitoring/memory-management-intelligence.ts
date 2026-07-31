// Memory management: OOM, sysctl, THP, hugepages, slab, zswap/zram, PSI, cgroup, KSM.

import {
  parseMemoryPsi,
  classifyMemoryPressure,
  type MemoryPsi,
  type PsiEntry,
} from './memory-intelligence.js';

export interface OomRiskBand {
  readonly id: string;
  readonly minScore: number;
  readonly maxScore: number;
  readonly label: string;
  readonly oomScoreAdj: number | null;
}

export const OOM_RISK_BANDS: readonly OomRiskBand[] = Object.freeze([
  { id: 'immune', minScore: 0, maxScore: 0, label: 'Immune', oomScoreAdj: -1000 },
  { id: 'protected', minScore: 1, maxScore: 200, label: 'Protected', oomScoreAdj: -500 },
  { id: 'normal', minScore: 201, maxScore: 600, label: 'Normal', oomScoreAdj: 0 },
  { id: 'elevated', minScore: 601, maxScore: 800, label: 'Elevated risk', oomScoreAdj: null },
  { id: 'critical', minScore: 801, maxScore: 1000, label: 'Kill likely', oomScoreAdj: null },
]);

export type OomProtectionLevel = 'soft' | 'hard' | 'immune';

export interface OomProtectionConfig {
  readonly oomScoreAdjust: number;
  readonly label: string;
}

export const OOM_PROTECTION_LEVELS: Readonly<Record<OomProtectionLevel, OomProtectionConfig>> = Object.freeze({
  soft: { oomScoreAdjust: -200, label: 'Soft protection' },
  hard: { oomScoreAdjust: -500, label: 'Hard protection' },
  immune: { oomScoreAdjust: -1000, label: 'OOM immune' },
});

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

export function nonNegative(value: unknown, fallback: number): number {
  const number = finiteNumber(value);
  return number != null && number >= 0 ? number : fallback;
}

export function boundedCount(value: unknown, fallback: number, maximum: number): number {
  const number = integerValue(value);
  if (number == null) return fallback;
  return Math.min(maximum, Math.max(1, number));
}

export function protectionLevel(value: unknown): OomProtectionLevel {
  return value === 'hard' || value === 'immune' ? value : 'soft';
}

export function classifyOomRiskBand(oomScore: unknown): OomRiskBand | { readonly id: 'unknown'; readonly label: 'Unknown' } {
  const score = integerValue(oomScore);
  if (score == null || score < 0 || score > 1000) return { id: 'unknown', label: 'Unknown' };
  const band = OOM_RISK_BANDS.find(row => score >= row.minScore && score <= row.maxScore);
  return band ?? OOM_RISK_BANDS[OOM_RISK_BANDS.length - 1] ?? { id: 'unknown', label: 'Unknown' };
}

export interface OomDashboardRow {
  readonly pid: number | null;
  readonly comm: string;
  readonly oomScore: number;
  readonly oomScoreAdj: number | null;
  readonly rssMb: number | null;
  readonly band: string;
  readonly bandLabel: string;
}

export function buildOomScoreDashboard(processes: unknown): {
  readonly rows: OomDashboardRow[];
  readonly topKillCandidates: OomDashboardRow[];
} {
  if (!Array.isArray(processes)) return { rows: [], topKillCandidates: [] };
  const rows: OomDashboardRow[] = [];
  for (const process of processes) {
    if (!isRecord(process)) continue;
    const score = integerValue(process.oomScore);
    if (score == null) continue;
    const band = classifyOomRiskBand(score);
    const comm = typeof process.comm === 'string'
      ? process.comm
      : typeof process.name === 'string' ? process.name : 'unknown';
    rows.push({
      pid: integerValue(process.pid),
      comm,
      oomScore: score,
      oomScoreAdj: integerValue(process.oomScoreAdj),
      rssMb: finiteNumber(process.rssMb),
      band: band.id,
      bandLabel: band.label,
    });
  }
  rows.sort((left, right) => right.oomScore - left.oomScore);
  return { rows, topKillCandidates: rows.slice(0, 15) };
}

export interface OomLogEvent {
  readonly type?: 'invoked' | 'freed';
  readonly pid?: number;
  readonly comm?: string;
  readonly totalVmKb?: number;
  readonly anonRssKb?: number;
  readonly taskMemKb?: number;
  readonly oomScoreAdj?: number;
  readonly freedKb?: number;
  readonly source?: string;
  readonly raw: string;
}

export function parseOomKillDmesgLine(line: unknown): OomLogEvent | null {
  const text = String(line ?? '');
  const killed = /Killed process (\d+) \(([^)]+)\) total-vm:(\d+)kB, anon-rss:(\d+)kB/.exec(text);
  if (killed) {
    const pid = integerValue(killed[1]);
    const comm = killed[2];
    const totalVmKb = integerValue(killed[3]);
    const anonRssKb = integerValue(killed[4]);
    if (pid != null && comm && totalVmKb != null && anonRssKb != null) {
      return { pid, comm, totalVmKb, anonRssKb, source: 'dmesg', raw: text.slice(0, 240) };
    }
  }
  const oomKill = /oom-kill:.*task_mem=(\d+).*process=(\d+).*comm=([^\s]+).*oom_score_adj=(-?\d+)/.exec(text);
  if (oomKill) {
    const taskMemKb = integerValue(oomKill[1]);
    const pid = integerValue(oomKill[2]);
    const comm = oomKill[3];
    const oomScoreAdj = integerValue(oomKill[4]);
    if (taskMemKb != null && pid != null && comm && oomScoreAdj != null) {
      return { pid, comm, taskMemKb, oomScoreAdj, source: 'oom-kill', raw: text.slice(0, 240) };
    }
  }
  if (/invoked oom-killer/.test(text)) {
    return { type: 'invoked', source: 'oom-killer', raw: text.slice(0, 120) };
  }
  const freed = /Freed (\d+)kB/.exec(text);
  const freedKb = integerValue(freed?.[1]);
  return freedKb == null ? null : { type: 'freed', freedKb, raw: text.slice(0, 120) };
}

export interface OomTimelineEvent extends OomLogEvent {
  readonly id: string;
  readonly triggeredBy?: { readonly timestamp: number; readonly raw: string } | null;
}


export {
  buildOomEventTimeline,
  suggestOomProtectionDropin,
  adviseOvercommitPolicy,
  detectWorkloadClass,
  recommendSwappiness,
  adviseDirtyRatios,
  analyzeHugepageSizing,
  adviseNumaHugepageAllocation,
  parseThpVmstat,
  summarizeThpActivity,
  computeMinFreeKbytesSafety,
  parseSlabinfo,
  analyzeZswapZramPolicy,
  classifyMemoryPressureEvents,
  parseCgroupMemoryLimits,
  parseKsmStats,
  type OomDropinResult,
  type WorkloadClass,
  type SlabCache,
  type CgroupMemoryLimit,
  type KsmStats,
} from './memory-management-oom.js';
