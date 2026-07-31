// PSI core pure helpers (triggers, summaries, cgroup ranking).
import { parseMemoryPsi, type MemoryPsi, type PsiEntry } from './memory-intelligence.js';
import {
  PSI_RESOURCES,
  PSI_METRICS,
  PSI_STALL_WARN,
  PSI_STALL_CRITICAL,
  PSI_REMEDIATION_ACTIONS,
  type PsiResource,
  type PsiMetric,
  type PsiWindow,
  type PsiLevel,
  type PsiTrigger,
  type ResourcePsiSummary,
  type SystemPsiSummary,
  type CgroupPressureRow,
} from './psi-intelligence.js';
import {
  isRecord,
  finiteNumber,
  isPsiResource,
  isPsiMetric,
  isPsiWindow,
  psiHistoryValue,
  peakAvg10 as peakAvg10Helper,
} from './psi-helpers.js';

export const parsePressureFile = parseMemoryPsi;



function boundedCount(value: unknown, fallback: number, maximum: number): number {
  const number = finiteNumber(value);
  if (number == null) return fallback;
  return Math.min(maximum, Math.max(1, Math.floor(number)));
}




function triggerShapeOk(value: Record<string, unknown>): boolean {
  if (!isPsiResource(value.resource) || !isPsiMetric(value.metric)) return false;
  if (value.windowLabel !== undefined && !isPsiWindow(value.windowLabel)) return false;
  if (typeof value.action !== 'string' || !Object.hasOwn(PSI_REMEDIATION_ACTIONS, value.action)) return false;
  return typeof value.enabled === 'boolean';
}

export function normalizePsiTrigger(value: unknown): PsiTrigger | null {
  if (!isRecord(value) || !triggerShapeOk(value)) return null;
  const thresholdPct = finiteNumber(value.thresholdPct);
  if (thresholdPct == null || thresholdPct < 0 || thresholdPct > 100) return null;
  const cooldown = finiteNumber(value.cooldownSec);
  return {
    id: typeof value.id === 'string' && value.id.trim() !== '' ? value.id : undefined,
    resource: value.resource as PsiResource,
    metric: value.metric as PsiMetric,
    thresholdPct,
    windowLabel: isPsiWindow(value.windowLabel) ? value.windowLabel : undefined,
    action: value.action as string,
    cooldownSec: cooldown == null ? undefined : Math.min(86_400, Math.max(0, cooldown)),
    enabled: value.enabled as boolean,
  };
}

function normalizePsiEntry(value: unknown): PsiEntry | null {
  if (!isRecord(value)) return null;
  const entry: PsiEntry = {};
  for (const key of ['avg10', 'avg60', 'avg300', 'total'] as const) {
    const number = finiteNumber(value[key]);
    if (number != null && number >= 0) entry[key] = number;
  }
  return Object.keys(entry).length > 0 ? entry : null;
}

function normalizePsi(value: unknown): MemoryPsi {
  if (!isRecord(value)) return { some: null, full: null };
  return {
    some: normalizePsiEntry(value.some),
    full: normalizePsiEntry(value.full),
  };
}

function peakAvg10(value: unknown): number {
  const psi = normalizePsi(value);
  return Math.max(psi.some?.avg10 ?? 0, psi.full?.avg10 ?? 0);
}

export function classifyPsiStall(avg10: unknown): PsiLevel {
  const value = finiteNumber(avg10);
  if (value == null || value <= 0) return 'ok';
  if (value >= PSI_STALL_CRITICAL) return 'critical';
  if (value >= PSI_STALL_WARN) return 'warning';
  return 'ok';
}

export function summarizeResourcePsi(resource: PsiResource, value: unknown): ResourcePsiSummary {
  const psi = normalizePsi(value);
  const peak = Math.max(psi.some?.avg10 ?? 0, psi.full?.avg10 ?? 0);
  return {
    resource,
    some: psi.some,
    full: psi.full,
    peakAvg10: peak,
    level: classifyPsiStall(peak),
  };
}

function pickBottleneck(cpu: unknown, memory: unknown, io: unknown): PsiResource | null {
  const rows: Array<{ resource: PsiResource; peak: number }> = [
    { resource: 'cpu', peak: peakAvg10(cpu) },
    { resource: 'memory', peak: peakAvg10(memory) },
    { resource: 'io', peak: peakAvg10(io) },
  ];
  rows.sort((left, right) => right.peak - left.peak);
  const first = rows[0];
  return first && first.peak > 0 ? first.resource : null;
}

export function buildSystemPsiSummary(cpu: unknown, memory: unknown, io: unknown): SystemPsiSummary {
  return {
    cpu: summarizeResourcePsi('cpu', cpu),
    memory: summarizeResourcePsi('memory', memory),
    io: summarizeResourcePsi('io', io),
    bottleneck: pickBottleneck(cpu, memory, io),
  };
}


export function buildSparklineSeries(
  history: unknown,
  resource: PsiResource,
  metric: PsiMetric = 'some',
  field: PsiWindow = 'avg10',
  maxPoints: number = 60,
): number[] {
  if (!Array.isArray(history)) return [];
  const result: number[] = [];
  for (const row of history.slice(-boundedCount(maxPoints, 60, 10_000))) {
    const value = psiHistoryValue(row, resource, metric, field);
    if (value != null) result.push(value);
  }
  return result;
}










export {
  buildTriggerKernelString,
  thresholdPctToKernelTrigger,
  evaluateTrigger,
  parseCgroupPressure,
  isFlatpakCgroupPath,
  flatpakAppIdFromPath,
  rankCgroupsByPressure,
  buildSliceSummary,
  type CgroupPressureRow,
} from './psi-core-more.js';
