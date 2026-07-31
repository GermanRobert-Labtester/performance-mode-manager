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

export type { CgroupPressureRow };
import {
  isRecord,
  finiteNumber,
  isPsiResource,
  isPsiMetric,
  isPsiWindow,
} from './psi-helpers.js';


function normalizePsiEntry(value: unknown): PsiEntry | null {
  if (!isRecord(value)) return null;
  const entry: PsiEntry = {};
  for (const key of ['avg10', 'avg60', 'avg300', 'total'] as const) {
    const number = finiteNumber(value[key]);
    if (number != null && number >= 0) entry[key] = number;
  }
  return Object.keys(entry).length > 0 ? entry : null;
}

function boundedCount(value: unknown, fallback: number, maximum: number): number {
  const number = finiteNumber(value);
  if (number == null) return fallback;
  return Math.min(maximum, Math.max(1, Math.floor(number)));
}

function normalizePsi(value: unknown): MemoryPsi {
  if (!isRecord(value)) return { some: null, full: null };
  const some = normalizePsiEntry(value.some);
  const full = normalizePsiEntry(value.full);
  return { some, full };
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
export function buildTriggerKernelString(metric: unknown, stallUs: unknown, windowUs: unknown): string | null {
  const normalizedMetric: PsiMetric = isPsiMetric(metric) ? metric : 'some';
  const stall = Number.parseInt(String(stallUs ?? ''), 10);
  const window = Number.parseInt(String(windowUs ?? ''), 10);
  const finite = Number.isFinite(stall) && Number.isFinite(window);
  const positive = stall > 0 && window > 0 && stall <= window;
  if (!finite || !positive) return null;
  return `${normalizedMetric} ${stall} ${window}`;
}
export function thresholdPctToKernelTrigger(
  metric: unknown,
  thresholdPct: unknown,
  windowUs: unknown = 1_000_000,
): string | null {
  const pct = finiteNumber(thresholdPct);
  const window = finiteNumber(windowUs);
  const pctOk = pct != null && pct > 0 && pct <= 100;
  const windowOk = window != null && window > 0;
  if (!pctOk || !windowOk) return null;
  const stallUs = Math.max(1, Math.round((pct! / 100) * window!));
  return buildTriggerKernelString(metric, stallUs, window);
}
function triggerMetricValue(trigger: Record<string, unknown>, systemPsi: Record<string, unknown>): number | null {
  if (!isPsiResource(trigger.resource) || !isPsiMetric(trigger.metric)) return null;
  const windowLabel: PsiWindow = isPsiWindow(trigger.windowLabel) ? trigger.windowLabel : 'avg10';
  const resource = systemPsi[trigger.resource];
  if (!isRecord(resource)) return null;
  const metric = resource[trigger.metric];
  if (!isRecord(metric)) return null;
  return finiteNumber(metric[windowLabel]);
}
export function evaluateTrigger(trigger: unknown, systemPsi: unknown): boolean {
  if (!isRecord(trigger) || trigger.enabled !== true || !isRecord(systemPsi)) return false;
  const threshold = finiteNumber(trigger.thresholdPct);
  if (threshold == null || threshold < 0) return false;
  const value = triggerMetricValue(trigger, systemPsi);
  return value != null && value >= threshold;
}
export function parseCgroupPressure(text: unknown, cgroupPath: unknown, name: unknown): CgroupPressureRow {
  const psi = parseMemoryPsi(text);
  const peak = Math.max(psi.some?.avg10 ?? 0, psi.full?.avg10 ?? 0);
  return {
    path: typeof cgroupPath === 'string' ? cgroupPath : '',
    name: typeof name === 'string' ? name : '',
    psi,
    peakAvg10: peak > 0 ? peak : null,
    level: classifyPsiStall(peak),
  };
}
export function isFlatpakCgroupPath(cgroupPath: unknown): boolean {
  return /app-flatpak-[^/]+\.scope/.test(String(cgroupPath ?? ''));
}
export function flatpakAppIdFromPath(cgroupPath: unknown): string | null {
  const match = /app-flatpak-([^/]+)\.scope/.exec(String(cgroupPath ?? ''));
  const encodedId = match?.[1];
  return encodedId ? encodedId.replace(/_/g, '.') : null;
}
export function rankCgroupsByPressure(
  cgroups: readonly CgroupPressureRow[] | null | undefined = [],
  limit: number = 20,
): Array<CgroupPressureRow & { readonly level: PsiLevel }> {
  return [...(cgroups ?? [])]
    .filter(row => row.peakAvg10 != null && Number.isFinite(row.peakAvg10))
    .sort((left, right) => (right.peakAvg10 ?? 0) - (left.peakAvg10 ?? 0))
    .slice(0, boundedCount(limit, 20, 1000))
    .map(row => ({ ...row, level: classifyPsiStall(row.peakAvg10) }));
}
export function buildSliceSummary(
  sliceRows: readonly CgroupPressureRow[] | null | undefined = [],
): Array<CgroupPressureRow & { readonly level: PsiLevel }> {
  return (sliceRows ?? []).map(row => ({
    ...row,
    level: classifyPsiStall(row.peakAvg10),
  }));
}
