// PSI text report section builders.
import {
  PSI_RESOURCES,
  PSI_STALL_CRITICAL,
  type PsiAnomaly,
  type PsiResource,
  type ResourcePsiSummary,
} from './psi-intelligence.js';
import { buildSparklineSeries } from './psi-core.js';
import {
  isRecord,
  finiteNumber,
  isPsiResource,
  isPsiMetric,
  systemResource,
  baselineMetrics,
} from './psi-helpers.js';

function reportSystemLines(system: unknown): string[] {
  const lines: string[] = [];
  for (const resource of PSI_RESOURCES) {
    const row = systemResource(system, resource);
    if (!row) continue;
    lines.push(`- ${resource}: some avg10=${row.some?.avg10?.toFixed(2) ?? '—'}%, full avg10=${row.full?.avg10?.toFixed(2) ?? '—'}%`);
  }
  if (isRecord(system) && isPsiResource(system.bottleneck)) {
    lines.push(`- Bottleneck resource: ${system.bottleneck}`);
  }
  return lines;
}

function reportHistoryLine(history: unknown): string | null {
  if (!Array.isArray(history) || history.length === 0) return null;
  const peakParts = PSI_RESOURCES.map((resource) => {
    const values = buildSparklineSeries(history, resource, 'some', 'avg10', history.length);
    const peak = values.length > 0 ? Math.max(...values) : null;
    return `${resource} ${peak == null ? '—' : peak.toFixed(1)}%`;
  });
  return `- 24h peak (sampled): ${peakParts.join(', ')}`;
}

function normalizeAnomalyRows(anomalies: unknown): PsiAnomaly[] {
  if (!Array.isArray(anomalies)) return [];
  const rows: PsiAnomaly[] = [];
  for (const value of anomalies) {
    if (!isRecord(value) || !isPsiResource(value.resource) || !isPsiMetric(value.metric)) continue;
    const current = finiteNumber(value.current);
    const baselineP99 = finiteNumber(value.baselineP99);
    if (current == null || baselineP99 == null) continue;
    rows.push({
      resource: value.resource,
      metric: value.metric,
      current,
      baselineP99,
      severity: current >= PSI_STALL_CRITICAL ? 'critical' : 'warning',
    });
  }
  return rows;
}

function reportAnomalyLines(anomalyRows: readonly PsiAnomaly[], baseline: unknown): string[] {
  if (anomalyRows.length > 0) {
    return [
      '- Anomalies:',
      ...anomalyRows.slice(0, 5).map(
        (anomaly) => `  - ${anomaly.resource} ${anomaly.metric} ${anomaly.current.toFixed(1)}% (baseline p99 ${anomaly.baselineP99.toFixed(1)}%)`,
      ),
    ];
  }
  if (isRecord(baseline) && (finiteNumber(baseline.sampleCount) ?? 0) >= 20) {
    return ['- No PSI anomalies vs 7-day baseline.'];
  }
  return [];
}

export function buildPsiReportSection({
  system,
  history = [],
  baseline = null,
  anomalies = [],
}: {
  readonly system?: unknown;
  readonly history?: unknown;
  readonly baseline?: unknown;
  readonly anomalies?: unknown;
}): string {
  const lines = ['## Pressure Stall Information (PSI)'];
  if (system) lines.push(...reportSystemLines(system));
  const historyLine = reportHistoryLine(history);
  if (historyLine) lines.push(historyLine);
  lines.push(...reportAnomalyLines(normalizeAnomalyRows(anomalies), baseline));
  return lines.join('\n');
}

