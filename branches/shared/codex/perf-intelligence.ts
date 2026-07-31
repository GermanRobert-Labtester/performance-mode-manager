// PMU hardware counters (perf stat) + THP activity from /proc/vmstat.

export const PMU_THRESHOLDS = Object.freeze({
  ipcLow: 0.5,
  l3MissHigh: 0.10,
  branchMissHigh: 0.05,
});

export type ThpCounterName =
  | 'thp_fault_alloc'
  | 'thp_collapse_alloc'
  | 'thp_collapse_alloc_failed'
  | 'thp_split_page'
  | 'thp_deferred_split_page'
  | 'pgdemote_khugepaged';

export const THP_COUNTERS: readonly ThpCounterName[] = Object.freeze([
  'thp_fault_alloc',
  'thp_collapse_alloc',
  'thp_collapse_alloc_failed',
  'thp_split_page',
  'thp_deferred_split_page',
  'pgdemote_khugepaged',
]);

export interface PmuMetrics {
  instructions?: number;
  cycles?: number;
  ghz?: number;
  frontendStallPct?: number;
  backendStallPct?: number;
  branchMisses?: number;
  cacheMisses?: number;
  contextSwitches?: number;
  ipc?: number;
}

export type ThpCounters = Partial<Record<ThpCounterName, number>>;

export function parsePerfStatLine(text: unknown): PmuMetrics {
  const src = String(text ?? '');
  const metrics: PmuMetrics = {};
  const patterns: ReadonlyArray<readonly [RegExp, keyof PmuMetrics]> = [
    [/([\d,]+)\s+instructions/, 'instructions'],
    [/([\d,]+)\s+cycles/, 'cycles'],
    [/([\d.]+)\s+GHz/, 'ghz'],
    [/([\d.]+)\s+stalled-cycles-frontend/, 'frontendStallPct'],
    [/([\d.]+)\s+stalled-cycles-backend/, 'backendStallPct'],
    [/([\d.]+)\s+branch-misses/, 'branchMisses'],
    [/([\d.]+)\s+cache-misses/, 'cacheMisses'],
    [/([\d,]+)\s+context-switches/, 'contextSwitches'],
  ];
  for (const [re, key] of patterns) {
    const m = re.exec(src);
    if (m) metrics[key] = Number.parseFloat(m[1].replace(/,/g, ''));
  }
  const instructions = metrics.instructions;
  const cycles = metrics.cycles;
  const hasInstructions = typeof instructions === 'number' && Number.isFinite(instructions);
  const hasCycles = typeof cycles === 'number' && Number.isFinite(cycles) && cycles > 0;
  if (hasInstructions && hasCycles) {
    metrics.ipc = (instructions as number) / (cycles as number);
  }
  return metrics;
}

export function classifyPmuMetrics(metrics: Readonly<PmuMetrics> = {}) {
  const hints: string[] = [];
  let level = 'ok';
  if (typeof metrics.ipc === 'number' && Number.isFinite(metrics.ipc) && metrics.ipc < PMU_THRESHOLDS.ipcLow) {
    level = 'warning';
    hints.push('Low IPC — CPU may be stalling on memory latency');
  }
  if (typeof metrics.cacheMisses === 'number' && Number.isFinite(metrics.cacheMisses) && metrics.cacheMisses > PMU_THRESHOLDS.l3MissHigh * 100) {
    hints.push('Elevated cache miss rate — working set may exceed cache');
  }
  if (typeof metrics.branchMisses === 'number' && Number.isFinite(metrics.branchMisses) && metrics.branchMisses > PMU_THRESHOLDS.branchMissHigh * 100) {
    hints.push('High branch misprediction — unpredictable code paths');
  }
  return { level, hints, metrics };
}

export function parseVmstatCounters(
  text: unknown,
  keys: readonly ThpCounterName[] = THP_COUNTERS,
): ThpCounters {
  const counters: ThpCounters = {};
  for (const line of String(text ?? '').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    const value = Number.parseInt(cols[1], 10);
    const key = cols[0];
    const matchedKey = keys.find(candidate => candidate === key);
    if (matchedKey && Number.isFinite(value)) counters[matchedKey] = value;
  }
  return counters;
}

export function computeThpRates(
  before: Readonly<ThpCounters> = {},
  after: Readonly<ThpCounters> = {},
  deltaSec = 1,
): Record<ThpCounterName, number> {
  const rates: Record<ThpCounterName, number> = {
    thp_fault_alloc: 0,
    thp_collapse_alloc: 0,
    thp_collapse_alloc_failed: 0,
    thp_split_page: 0,
    thp_deferred_split_page: 0,
    pgdemote_khugepaged: 0,
  };
  for (const key of THP_COUNTERS) {
    const b = before[key] ?? 0;
    const a = after[key] ?? 0;
    rates[key] = deltaSec > 0 ? (a - b) / deltaSec : 0;
  }
  return rates;
}

export function classifyThpActivity(rates: Readonly<ThpCounters> = {}) {
  const hints: string[] = [];
  let level = 'ok';
  const failRate = rates.thp_collapse_alloc_failed ?? 0;
  const splitRate = rates.thp_split_page ?? 0;
  const collapseRate = rates.thp_collapse_alloc ?? 0;
  if (failRate > 5) {
    level = 'warning';
    hints.push('High THP collapse failures — memory fragmentation may block hugepage promotion');
  }
  if (splitRate > 10 && collapseRate < 1) {
    level = 'warning';
    hints.push('THP thrashing detected — workload may not benefit from transparent hugepages');
  }
  return { level, hints, rates };
}
