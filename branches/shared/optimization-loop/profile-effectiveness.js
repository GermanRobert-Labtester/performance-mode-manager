// Profile effectiveness score — latency, throughput, thermals, power, and noise.

export function normaliseMetric(value, { min = 0, max = 100, invert = false } = {}) {
  if (!Number.isFinite(value)) return null;
  const clamped = Math.max(min, Math.min(max, value));
  const ratio = (clamped - min) / (max - min || 1);
  const score = invert ? 1 - ratio : ratio;
  return Math.round(score * 100);
}

export function scoreProfileEffectiveness(metrics = {}) {
  const dimensions = {
    latency: normaliseMetric(metrics.latencyMs, { min: 0, max: 200, invert: true }),
    throughput: normaliseMetric(metrics.throughputOps, { min: 0, max: 50000 }),
    thermals: normaliseMetric(metrics.cpuTempC, { min: 40, max: 95, invert: true }),
    power: normaliseMetric(metrics.powerW, { min: 5, max: 65, invert: metrics.onBattery === true }),
    noise: normaliseMetric(metrics.fanRpm, { min: 0, max: 6000, invert: true }),
  };
  const values = Object.values(dimensions).filter(v => v != null);
  const overall = values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : null;
  return {
    overall,
    dimensions,
    sampleCount: values.length,
    verdict: overall == null ? 'insufficient_data'
      : overall >= 75 ? 'effective'
        : overall >= 50 ? 'mixed' : 'ineffective',
  };
}

export function compareEffectiveness(before = {}, after = {}) {
  const a = scoreProfileEffectiveness(before);
  const b = scoreProfileEffectiveness(after);
  const delta = (a.overall != null && b.overall != null) ? b.overall - a.overall : null;
  return { before: a, after: b, delta, improved: delta != null && delta > 0 };
}