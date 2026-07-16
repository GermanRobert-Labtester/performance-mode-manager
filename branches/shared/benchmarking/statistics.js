// Statistical confidence scoring for benchmark comparisons.

export function mean(values = []) {
  const nums = values.filter(Number.isFinite);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function stddev(values = []) {
  const nums = values.filter(Number.isFinite);
  if (nums.length < 2) return null;
  const m = mean(nums);
  const variance = nums.reduce((acc, v) => acc + (v - m) ** 2, 0) / (nums.length - 1);
  return Math.sqrt(variance);
}

export function percentile(sortedValues, p) {
  const nums = [...sortedValues].filter(Number.isFinite).sort((a, b) => a - b);
  if (!nums.length) return null;
  const rank = (p / 100) * (nums.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return nums[lo];
  const weight = rank - lo;
  return nums[lo] * (1 - weight) + nums[hi] * weight;
}

/**
 * Two-sample confidence interval for the mean difference (after - before).
 * Uses pooled standard error; adequate for repeated benchmark runs.
 */
export function confidenceInterval(before = [], after = [], { confidence = 0.95 } = {}) {
  const b = before.filter(Number.isFinite);
  const a = after.filter(Number.isFinite);
  if (b.length < 2 || a.length < 2) {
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
  const mb = mean(b);
  const ma = mean(a);
  const sb = stddev(b);
  const sa = stddev(a);
  const se = Math.sqrt((sb ** 2) / b.length + (sa ** 2) / a.length);
  const delta = ma - mb;
  if (!Number.isFinite(se) || se === 0) {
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
  // Normal z for 95% ≈ 1.96; 90% ≈ 1.645
  const z = confidence >= 0.95 ? 1.96 : confidence >= 0.9 ? 1.645 : 1.28;
  const margin = z * se;
  const low = delta - margin;
  const high = delta + margin;
  const distinguishable = low > 0 || high < 0;
  const noiseFloor = mb ? (margin / Math.abs(mb)) * 100 : null;
  return {
    delta,
    low,
    high,
    margin,
    confidence,
    distinguishable,
    noiseFloor,
    relativeNoisePct: mb ? Math.abs((delta / mb) * 100) : null,
    beforeMean: mb,
    afterMean: ma,
    beforeStd: sb,
    afterStd: sa,
  };
}

export function coefficientOfVariation(values = []) {
  const m = mean(values);
  const s = stddev(values);
  if (!Number.isFinite(m) || m === 0 || !Number.isFinite(s)) return null;
  return (s / m) * 100;
}

export function scoreConfidence(before = [], after = [], opts = {}) {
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

export function aggregateMetricRuns(runs, metricPath) {
  const values = [];
  for (const run of runs ?? []) {
    const parts = metricPath.split('.');
    let cur = run;
    for (const p of parts) {
      cur = cur?.[p];
    }
    if (Number.isFinite(cur)) values.push(cur);
  }
  return values;
}