// PSI anomaly detection, thresholds, and MOTD line.
import {
  PSI_STALL_WARN,
  PSI_STALL_CRITICAL,
  PSI_RESOURCES,
  classifyPsiStall,
  type PsiAnomaly,
  type PsiResource,
  type PsiMetric,
} from './psi-intelligence.js';
import {
  isRecord,
  finiteNumber,
  baselineMetrics,
  peakAvg10,
  type BaselineMetric,
} from './psi-helpers.js';

function anomalyFromBaseline(row: BaselineMetric, systemPsi: Record<string, unknown>): PsiAnomaly | null {
  const resource = systemPsi[row.resource];
  if (!isRecord(resource)) return null;
  const metric = resource[row.metric];
  if (!isRecord(metric)) return null;
  const current = finiteNumber(metric.avg10);
  if (current == null) return null;
  const elevated = current > row.p99 * 1.5 && current >= PSI_STALL_WARN;
  if (!elevated) return null;
  return {
    resource: row.resource,
    metric: row.metric,
    current,
    baselineP99: row.p99,
    severity: current >= PSI_STALL_CRITICAL ? 'critical' : 'warning',
  };
}

export function detectPsiAnomalies(systemPsi: unknown, baseline: unknown): PsiAnomaly[] {
  if (!isRecord(systemPsi)) return [];
  const anomalies: PsiAnomaly[] = [];
  for (const row of baselineMetrics(baseline)) {
    const anomaly = anomalyFromBaseline(row, systemPsi);
    if (anomaly) anomalies.push(anomaly);
  }
  return anomalies;
}

export function recommendTriggerThresholds(baseline: unknown): Array<{
  readonly resource: PsiResource;
  readonly metric: PsiMetric;
  readonly recommendedPct: number;
  readonly baselineP99: number;
  readonly reason: string;
}> {
  return baselineMetrics(baseline).map(row => {
    const threshold = Math.max(PSI_STALL_WARN, Math.round(row.p99 * 2.5 * 10) / 10);
    return {
      resource: row.resource,
      metric: row.metric,
      recommendedPct: threshold,
      baselineP99: row.p99,
      reason: `2.5× your 99th percentile (${row.p99.toFixed(2)}%) — catches real spikes, not normal noise.`,
    };
  });
}


export function buildPsiMotdLine(systemPsi: unknown): string {
  const parts = PSI_RESOURCES.map(resource => {
    const row = isRecord(systemPsi) ? systemPsi[resource] : null;
    const peak = peakAvg10(row);
    const label = resource === 'memory' ? 'Mem' : resource === 'io' ? 'IO' : 'CPU';
    const level = classifyPsiStall(peak);
    const suffix = level === 'critical' ? ' [CRIT]' : level === 'warning' ? ' [WARN]' : '';
    return `${label} ${peak.toFixed(1)}%${suffix}`;
  });
  const anyWarn = parts.some(part => part.includes('['));
  const headline = anyWarn ? 'memory contention detected' : 'all nominal';
  return `Pressure: ${parts.join(' / ')} — ${headline}`;
}
