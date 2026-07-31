// Profile effectiveness score — latency, throughput, thermals, power, and noise.

export interface EffectivenessMetrics {
  readonly latencyMs?: number | null;
  readonly throughputOps?: number | null;
  readonly cpuTempC?: number | null;
  readonly powerW?: number | null;
  readonly fanRpm?: number | null;
  readonly onBattery?: boolean;
}

export type EffectivenessVerdict = 'insufficient_data' | 'effective' | 'mixed' | 'ineffective';

export function normaliseMetric(
  value: unknown,
  { min = 0, max = 100, invert = false }: { readonly min?: number; readonly max?: number; readonly invert?: boolean } = {},
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const clamped = Math.max(min, Math.min(max, value));
  const ratio = (clamped - min) / (max - min || 1);
  const score = invert ? 1 - ratio : ratio;
  return Math.round(score * 100);
}

export function scoreProfileEffectiveness(metrics: EffectivenessMetrics = {}) {
  const dimensions = {
    latency: normaliseMetric(metrics.latencyMs, { min: 0, max: 200, invert: true }),
    throughput: normaliseMetric(metrics.throughputOps, { min: 0, max: 50000 }),
    thermals: normaliseMetric(metrics.cpuTempC, { min: 40, max: 95, invert: true }),
    power: normaliseMetric(metrics.powerW, { min: 5, max: 65, invert: metrics.onBattery === true }),
    noise: normaliseMetric(metrics.fanRpm, { min: 0, max: 6000, invert: true }),
  };
  const values = Object.values(dimensions).filter((value): value is number => value !== null);
  const overall = values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : null;
  const verdict: EffectivenessVerdict = overall == null ? 'insufficient_data'
    : overall >= 75 ? 'effective'
      : overall >= 50 ? 'mixed' : 'ineffective';
  return {
    overall,
    dimensions,
    sampleCount: values.length,
    verdict,
  };
}

export function compareEffectiveness(before: EffectivenessMetrics = {}, after: EffectivenessMetrics = {}) {
  const a = scoreProfileEffectiveness(before);
  const b = scoreProfileEffectiveness(after);
  const delta = (a.overall != null && b.overall != null) ? b.overall - a.overall : null;
  return { before: a, after: b, delta, improved: delta != null && delta > 0 };
}
