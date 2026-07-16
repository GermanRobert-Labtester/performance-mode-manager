export function latencyPercentiles(samples = []) {
  const values = samples.filter(Number.isFinite).sort((a, b) => a - b);
  const at = p => values.length ? values[Math.min(values.length - 1, Math.ceil(p * values.length) - 1)] : null;
  return { count: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}
