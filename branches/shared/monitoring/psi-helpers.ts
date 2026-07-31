// Shared PSI pure helpers used by analysis/baseline/report modules.
import {
  type PsiResource,
  type PsiMetric,
  type PsiWindow,
  summarizeResourcePsi,
  type ResourcePsiSummary,
} from './psi-intelligence.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function isPsiResource(value: unknown): value is PsiResource {
  return value === 'cpu' || value === 'memory' || value === 'io';
}

export function isPsiMetric(value: unknown): value is PsiMetric {
  return value === 'some' || value === 'full';
}

export function isPsiWindow(value: unknown): value is PsiWindow {
  return value === 'avg10' || value === 'avg60' || value === 'avg300';
}

export function psiHistoryValue(
  row: unknown,
  resource: PsiResource,
  metric: PsiMetric,
  field: PsiWindow,
): number | null {
  if (!isRecord(row)) return null;
  const root = isRecord(row.system) ? row.system : row;
  const resourceRow = root[resource];
  if (!isRecord(resourceRow)) return null;
  const metricRow = resourceRow[metric];
  if (!isRecord(metricRow)) return null;
  const value = finiteNumber(metricRow[field]);
  return value != null && value >= 0 ? value : null;
}

export interface BaselineMetric {
  readonly resource: PsiResource;
  readonly metric: PsiMetric;
  readonly mean: number;
  readonly p95: number;
  readonly p99: number;
  readonly count: number;
}

export function baselineMetrics(value: unknown): BaselineMetric[] {
  if (!isRecord(value) || !Array.isArray(value.metrics)) return [];
  const rows: BaselineMetric[] = [];
  for (const item of value.metrics) {
    if (!isRecord(item) || !isPsiResource(item.resource) || !isPsiMetric(item.metric)) continue;
    const mean = finiteNumber(item.mean);
    const p95 = finiteNumber(item.p95);
    const p99 = finiteNumber(item.p99);
    const count = finiteNumber(item.count);
    const missingStats = mean == null || p95 == null;
    const missingCounts = p99 == null || count == null || count < 0;
    if (missingStats || missingCounts) continue;
    rows.push({ resource: item.resource, metric: item.metric, mean, p95, p99, count });
  }
  return rows;
}

export function systemResource(value: unknown, resource: PsiResource): ResourcePsiSummary | null {
  if (!isRecord(value)) return null;
  const row = value[resource];
  if (!isRecord(row)) return null;
  return summarizeResourcePsi(resource, row);
}

export function peakAvg10(value: unknown): number {
  if (!isRecord(value)) return 0;
  const some = isRecord(value.some) ? finiteNumber(value.some.avg10) ?? 0 : 0;
  const full = isRecord(value.full) ? finiteNumber(value.full.avg10) ?? 0 : 0;
  return Math.max(some, full);
}
