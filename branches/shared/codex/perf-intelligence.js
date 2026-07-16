// PMU hardware counters (perf stat) + THP activity from /proc/vmstat.

export const PMU_THRESHOLDS = Object.freeze({
  ipcLow: 0.5,
  l3MissHigh: 0.10,
  branchMissHigh: 0.05,
});

export const THP_COUNTERS = Object.freeze([
  'thp_fault_alloc',
  'thp_collapse_alloc',
  'thp_collapse_alloc_failed',
  'thp_split_page',
  'thp_deferred_split_page',
  'pgdemote_khugepaged',
]);

export function parsePerfStatLine(text) {
  const src = String(text ?? '');
  const metrics = {};
  const patterns = [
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
  if (Number.isFinite(metrics.instructions) && Number.isFinite(metrics.cycles) && metrics.cycles > 0) {
    metrics.ipc = metrics.instructions / metrics.cycles;
  }
  return metrics;
}

export function classifyPmuMetrics(metrics = {}) {
  const hints = [];
  let level = 'ok';
  if (Number.isFinite(metrics.ipc) && metrics.ipc < PMU_THRESHOLDS.ipcLow) {
    level = 'warning';
    hints.push('Low IPC — CPU may be stalling on memory latency');
  }
  if (Number.isFinite(metrics.cacheMisses) && metrics.cacheMisses > PMU_THRESHOLDS.l3MissHigh * 100) {
    hints.push('Elevated cache miss rate — working set may exceed cache');
  }
  if (Number.isFinite(metrics.branchMisses) && metrics.branchMisses > PMU_THRESHOLDS.branchMissHigh * 100) {
    hints.push('High branch misprediction — unpredictable code paths');
  }
  return { level, hints, metrics };
}

export function parseVmstatCounters(text, keys = THP_COUNTERS) {
  const counters = {};
  for (const line of String(text ?? '').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    const value = Number.parseInt(cols[1], 10);
    if (keys.includes(cols[0]) && Number.isFinite(value)) counters[cols[0]] = value;
  }
  return counters;
}

export function computeThpRates(before = {}, after = {}, deltaSec = 1) {
  const rates = {};
  for (const key of THP_COUNTERS) {
    const b = before[key] ?? 0;
    const a = after[key] ?? 0;
    rates[key] = deltaSec > 0 ? (a - b) / deltaSec : 0;
  }
  return rates;
}

export function classifyThpActivity(rates = {}) {
  const hints = [];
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