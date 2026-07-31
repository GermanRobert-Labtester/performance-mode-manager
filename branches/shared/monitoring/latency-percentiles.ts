export interface LatencyPercentileSummary {
  count: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function latencyPercentiles(samples: readonly unknown[] = []): LatencyPercentileSummary {
  const values = samples.filter(isFiniteNumber).sort((a, b) => a - b);
  const at = (percentile: number): number | null => values.length
    ? values[Math.min(values.length - 1, Math.ceil(percentile * values.length) - 1)] ?? null
    : null;
  return { count: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}
