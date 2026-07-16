// Before/after comparison for profiles, benchmarks, and config snapshots.

function formatDelta(before, after, { unit = '', higherIsBetter = false, label = 'metric' } = {}) {
  const b = Number.isFinite(before) ? before : null;
  const a = Number.isFinite(after) ? after : null;
  if (b == null && a == null) {
    return { label, before: null, after: null, deltaPct: null, verdict: 'unknown', line: `${label}: — → —` };
  }
  if (b == null) {
    return { label, before: null, after: a, deltaPct: null, verdict: 'unknown', line: `${label}: — → ${a}${unit}` };
  }
  if (a == null) {
    return { label, before: b, after: null, deltaPct: null, verdict: 'unknown', line: `${label}: ${b}${unit} → —` };
  }
  let deltaPct = null;
  if (b !== 0) deltaPct = ((a - b) / b) * 100;
  else if (a !== 0) deltaPct = 100;
  const improved = higherIsBetter ? a > b : a < b;
  const regressed = higherIsBetter ? a < b : a > b;
  const unchanged = a === b;
  const verdict = unchanged ? 'unchanged' : improved ? 'improved' : regressed ? 'regressed' : 'unchanged';
  const sign = deltaPct == null ? '' : deltaPct > 0 ? '+' : '';
  const pctText = deltaPct == null ? '' : ` (${sign}${deltaPct.toFixed(1)}%)`;
  const mark = verdict === 'improved' ? '✓' : verdict === 'regressed' ? '✗' : '·';
  const line = `${label}: ${b}${unit} → ${a}${unit}${pctText} ${mark}`;
  return { label, before: b, after: a, deltaPct, verdict, line };
}

/**
 * @param {Record<string, number | null | undefined>} before
 * @param {Record<string, number | null | undefined>} after
 * @param {Array<{ key: string, label?: string, unit?: string, higherIsBetter?: boolean }>} metrics
 */
export function compareMetricMaps(before = {}, after = {}, metrics = []) {
  return metrics.map(metric => formatDelta(
    before[metric.key],
    after[metric.key],
    {
      label: metric.label ?? metric.key,
      unit: metric.unit ?? '',
      higherIsBetter: Boolean(metric.higherIsBetter),
    },
  ));
}

/**
 * @param {{ before?: object, after?: object, metrics?: Array<object> }} input
 */
export function buildComparisonReport(input = {}) {
  const rows = compareMetricMaps(input.before ?? {}, input.after ?? {}, input.metrics ?? []);
  const regressions = rows.filter(row => row.verdict === 'regressed');
  const improvements = rows.filter(row => row.verdict === 'improved');
  return {
    rows,
    regressions,
    improvements,
    summary: regressions.length
      ? `${regressions.length} regression(s) detected`
      : improvements.length
        ? `${improvements.length} improvement(s)`
        : 'No material change',
    changePoint: input.changePoint ?? null,
  };
}

export function compareSnapshots(beforeSnap, afterSnap) {
  const metrics = [
    { key: 'bootSec', label: 'Boot time', unit: 's', higherIsBetter: false },
    { key: 'swappiness', label: 'swappiness', higherIsBetter: false },
    { key: 'stressOps', label: 'stress-ng ops/s', higherIsBetter: true },
  ];
  const before = {
    bootSec: beforeSnap?.bootSec ?? beforeSnap?.boot?.seconds,
    swappiness: beforeSnap?.tunables?.swappiness ?? beforeSnap?.swappiness,
    stressOps: beforeSnap?.benchmark?.opsPerSec ?? beforeSnap?.stressOps,
  };
  const after = {
    bootSec: afterSnap?.bootSec ?? afterSnap?.boot?.seconds,
    swappiness: afterSnap?.tunables?.swappiness ?? afterSnap?.swappiness,
    stressOps: afterSnap?.benchmark?.opsPerSec ?? afterSnap?.stressOps,
  };
  return buildComparisonReport({ before, after, metrics, changePoint: afterSnap?.capturedAt ?? null });
}

export { formatDelta };