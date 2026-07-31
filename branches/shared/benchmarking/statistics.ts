// Statistical confidence scoring for benchmark comparisons.

function finiteNumbers(values: readonly unknown[]): number[] {
  return values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
}

export function mean(values: readonly unknown[] = []): number | null {
  const nums = finiteNumbers(values);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function stddev(values: readonly unknown[] = []): number | null {
  const nums = finiteNumbers(values);
  if (nums.length < 2) return null;
  const m = mean(nums);
  if (m === null) return null;
  const variance = nums.reduce((acc, value) => acc + (value - m) ** 2, 0) / (nums.length - 1);
  return Math.sqrt(variance);
}

export function percentile(sortedValues: readonly unknown[], p: number): number | null {
  const nums = finiteNumbers(sortedValues).sort((a, b) => a - b);
  if (!nums.length) return null;
  const rank = (p / 100) * (nums.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const lowValue = nums[lo];
  const highValue = nums[hi];
  if (lowValue === undefined || highValue === undefined) return null;
  if (lo === hi) return lowValue;
  const weight = rank - lo;
  return lowValue * (1 - weight) + highValue * weight;
}

/**
 * Two-sample confidence interval for the mean difference (after - before).
 * Uses pooled standard error; adequate for repeated benchmark runs.
 */
function sparseInterval(
  b: readonly number[],
  a: readonly number[],
  confidence: number,
) {
  const mb = mean(b);
  const ma = mean(a);
  const delta = (mb != null && ma != null) ? ma - mb : null;
  const relativeNoisePct = mb && delta != null ? Math.abs((delta / mb) * 100) : null;
  const largeEffect = relativeNoisePct != null && relativeNoisePct >= 8;
  return {
    delta,
    low: delta,
    high: delta,
    confidence,
    distinguishable: largeEffect,
    reason: largeEffect ? 'large_effect_single_sample' : 'insufficient_samples',
    relativeNoisePct,
    beforeMean: mb,
    afterMean: ma,
  };
}

function zeroSeInterval(delta: number, mb: number, confidence: number) {
  return {
    delta,
    low: delta,
    high: delta,
    confidence,
    distinguishable: delta !== 0,
    noiseFloor: 0,
    relativeNoisePct: mb ? Math.abs((delta / mb) * 100) : null,
  };
}

export function confidenceInterval(
  before: readonly unknown[] = [],
  after: readonly unknown[] = [],
  { confidence = 0.95 }: { readonly confidence?: number } = {},
) {
  const b = finiteNumbers(before);
  const a = finiteNumbers(after);
  if (b.length < 2 || a.length < 2) return sparseInterval(b, a, confidence);

  const mb = mean(b);
  const ma = mean(a);
  const sb = stddev(b);
  const sa = stddev(a);
  if (mb === null || ma === null || sb === null || sa === null) {
    return {
      delta: null, low: null, high: null, confidence, distinguishable: false,
      reason: 'insufficient_samples', relativeNoisePct: null,
    };
  }
  const se = Math.sqrt((sb ** 2) / b.length + (sa ** 2) / a.length);
  const delta = ma - mb;
  if (!Number.isFinite(se) || se === 0) return zeroSeInterval(delta, mb, confidence);

  // Normal z for 95% ≈ 1.96; 90% ≈ 1.645
  const z = confidence >= 0.95 ? 1.96 : confidence >= 0.9 ? 1.645 : 1.28;
  const margin = z * se;
  const low = delta - margin;
  const high = delta + margin;
  return {
    delta,
    low,
    high,
    margin,
    confidence,
    distinguishable: low > 0 || high < 0,
    noiseFloor: mb ? (margin / Math.abs(mb)) * 100 : null,
    relativeNoisePct: mb ? Math.abs((delta / mb) * 100) : null,
    beforeMean: mb,
    afterMean: ma,
    beforeStd: sb,
    afterStd: sa,
  };
}

export function coefficientOfVariation(values: readonly unknown[] = []): number | null {
  const m = mean(values);
  const s = stddev(values);
  if (m === null || m === 0 || s === null) return null;
  return (s / m) * 100;
}

export function scoreConfidence(
  before: readonly unknown[] = [],
  after: readonly unknown[] = [],
  opts: { readonly confidence?: number } = {},
) {
  const ci = confidenceInterval(before, after, opts);
  const beforeCv = coefficientOfVariation(before);
  const afterCv = coefficientOfVariation(after);
  const maxCv = Math.max(beforeCv ?? 0, afterCv ?? 0);
  let score = 0;
  if (ci.distinguishable) score += 50;
  if (maxCv < 5) score += 30;
  else if (maxCv < 10) score += 15;
  if ((before?.length ?? 0) >= 5 && (after?.length ?? 0) >= 5) score += 20;
  return {
    score: Math.min(100, score),
    ci,
    beforeCv,
    afterCv,
    unstable: maxCv >= 15,
    tooSmallToDetect: !ci.distinguishable && ci.delta != null,
    message: ci.distinguishable
      ? 'Change exceeds noise band with stated confidence.'
      : 'Change too small to distinguish from variance.',
  };
}

export function aggregateMetricRuns(runs: readonly unknown[] | null | undefined, metricPath: string): number[] {
  const values: number[] = [];
  for (const run of runs ?? []) {
    const parts = metricPath.split('.');
    let cur: unknown = run;
    for (const p of parts) {
      cur = typeof cur === 'object' && cur !== null ? Reflect.get(cur, p) : undefined;
    }
    if (typeof cur === 'number' && Number.isFinite(cur)) values.push(cur);
  }
  return values;
}
