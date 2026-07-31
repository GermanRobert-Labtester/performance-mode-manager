// PSI baseline computation and anomaly detection.
import {
  PSI_RESOURCES,
  PSI_METRICS,
  type PsiBaseline,
} from './psi-intelligence.js';
import {
  isRecord,
  finiteNumber,
  isPsiResource,
  isPsiMetric,
  psiHistoryValue,
  baselineMetrics,
  type BaselineMetric,
} from './psi-helpers.js';

function collectMetricValues(
  rows: readonly unknown[],
  resource: import('./psi-intelligence.js').PsiResource,
  metric: import('./psi-intelligence.js').PsiMetric,
): number[] {
  const values: number[] = [];
  for (const sample of rows) {
    if (!isRecord(sample) || !isRecord(sample.system)) continue;
    const value = psiHistoryValue(sample, resource, metric, 'avg10');
    if (value != null) values.push(value);
  }
  values.sort((left, right) => left - right);
  return values;
}

function metricStatsFromValues(
  resource: import('./psi-intelligence.js').PsiResource,
  metric: import('./psi-intelligence.js').PsiMetric,
  values: readonly number[],
): BaselineMetric | null {
  if (values.length === 0) return null;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const last = values[values.length - 1];
  const p95 = values[Math.floor(values.length * 0.95)] ?? last;
  const p99 = values[Math.floor(values.length * 0.99)] ?? last;
  if (last == null || p95 == null || p99 == null) return null;
  return { resource, metric, mean, p95, p99, count: values.length };
}

export function computePsiBaseline(samples: unknown): PsiBaseline {
  const rows = Array.isArray(samples) ? samples : [];
  const metrics: BaselineMetric[] = [];
  for (const resource of PSI_RESOURCES) {
    for (const metric of PSI_METRICS) {
      const row = metricStatsFromValues(resource, metric, collectMetricValues(rows, resource, metric));
      if (row) metrics.push(row);
    }
  }
  return { metrics, sampleCount: rows.length, computedAt: Date.now() };
}

export {
  detectPsiAnomalies,
  recommendTriggerThresholds,
  buildPsiMotdLine,
} from './psi-baseline-more.js';
