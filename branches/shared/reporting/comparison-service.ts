// Before/after comparison for profiles, benchmarks, and config snapshots.

interface MetricDefinition {
  readonly key: string;
  readonly label?: string;
  readonly unit?: string;
  readonly higherIsBetter?: boolean;
}

interface FormatOptions {
  readonly unit?: string;
  readonly higherIsBetter?: boolean;
  readonly label?: string;
}

type ComparisonVerdict = 'improved' | 'regressed' | 'unchanged' | 'unknown';

export interface ComparisonRow {
  readonly label: string;
  readonly before: number | null;
  readonly after: number | null;
  readonly deltaPct: number | null;
  readonly verdict: ComparisonVerdict;
  readonly line: string;
}

export interface ComparisonReport {
  readonly rows: ComparisonRow[];
  readonly regressions: ComparisonRow[];
  readonly improvements: ComparisonRow[];
  readonly summary: string;
  readonly changePoint: unknown;
}

interface ComparisonInput {
  readonly before?: Readonly<Record<string, number | null | undefined>>;
  readonly after?: Readonly<Record<string, number | null | undefined>>;
  readonly metrics?: readonly MetricDefinition[];
  readonly changePoint?: unknown;
}

interface SnapshotShape {
  readonly capturedAt?: unknown;
  readonly bootSec?: number | null;
  readonly boot?: { readonly seconds?: number | null };
  readonly tunables?: { readonly swappiness?: number | null };
  readonly swappiness?: number | null;
  readonly benchmark?: { readonly opsPerSec?: number | null };
  readonly stressOps?: number | null;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function deltaVerdict(
  before: number,
  after: number,
  higherIsBetter: boolean,
): ComparisonRow['verdict'] {
  if (after === before) return 'unchanged';
  const improved = higherIsBetter ? after > before : after < before;
  return improved ? 'improved' : 'regressed';
}

function formatDelta(
  before: number | null | undefined,
  after: number | null | undefined,
  { unit = '', higherIsBetter = false, label = 'metric' }: FormatOptions = {},
): ComparisonRow {
  const b = finiteOrNull(before);
  const a = finiteOrNull(after);
  if (b == null || a == null) {
    const left = b == null ? '—' : `${b}${unit}`;
    const right = a == null ? '—' : `${a}${unit}`;
    return { label, before: b, after: a, deltaPct: null, verdict: 'unknown', line: `${label}: ${left} → ${right}` };
  }
  let deltaPct: number | null = null;
  if (b !== 0) deltaPct = ((a - b) / b) * 100;
  else if (a !== 0) deltaPct = 100;
  const verdict = deltaVerdict(b, a, higherIsBetter);
  const sign = deltaPct == null ? '' : deltaPct > 0 ? '+' : '';
  const pctText = deltaPct == null ? '' : ` (${sign}${deltaPct.toFixed(1)}%)`;
  const mark = verdict === 'improved' ? '✓' : verdict === 'regressed' ? '✗' : '·';
  return {
    label,
    before: b,
    after: a,
    deltaPct,
    verdict,
    line: `${label}: ${b}${unit} → ${a}${unit}${pctText} ${mark}`,
  };
}

/**
 * @param {Record<string, number | null | undefined>} before
 * @param {Record<string, number | null | undefined>} after
 * @param {Array<{ key: string, label?: string, unit?: string, higherIsBetter?: boolean }>} metrics
 */
export function compareMetricMaps(
  before: Readonly<Record<string, number | null | undefined>> = {},
  after: Readonly<Record<string, number | null | undefined>> = {},
  metrics: readonly MetricDefinition[] = [],
): ComparisonRow[] {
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
export function buildComparisonReport(input: ComparisonInput = {}): ComparisonReport {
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

export function compareSnapshots(
  beforeSnap: SnapshotShape | null | undefined,
  afterSnap: SnapshotShape | null | undefined,
): ComparisonReport {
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
