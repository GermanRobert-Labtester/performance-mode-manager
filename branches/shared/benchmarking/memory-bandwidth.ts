// Memory bandwidth test — copy throughput and latency without excessive allocation.

export interface CopyThroughputOptions { readonly sizeMb?: number; readonly iterations?: number; readonly now?: () => number }
export interface CopyLatencyOptions { readonly sizeKb?: number; readonly iterations?: number; readonly now?: () => number }

export function measureCopyThroughput({
  sizeMb = 32,
  iterations = 4,
  now = () => performance.now(),
}: CopyThroughputOptions = {}) {
  const bytes = Math.max(1, Math.min(sizeMb, 256)) * 1024 * 1024;
  const src = Buffer.alloc(bytes, 0xab);
  const dst = Buffer.alloc(bytes);
  const samples: Array<{ elapsedMs: number; mibPerSec: number | null }> = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = now();
    src.copy(dst);
    const elapsed = now() - t0;
    const mibPerSec = elapsed > 0 ? (bytes / (1024 * 1024)) / (elapsed / 1000) : null;
    samples.push({ elapsedMs: elapsed, mibPerSec });
  }
  const mibValues = samples.map(sample => sample.mibPerSec).filter((value): value is number => value !== null && Number.isFinite(value));
  const mean = mibValues.length
    ? mibValues.reduce((a, b) => a + b, 0) / mibValues.length
    : null;
  return {
    available: mibValues.length > 0,
    sizeMb: bytes / (1024 * 1024),
    iterations,
    samples,
    mibPerSec: mean,
    score: mean,
    workload: 'memory-copy-throughput',
  };
}

export function measureCopyLatency({
  sizeKb = 4,
  iterations = 500,
  now = () => performance.now(),
}: CopyLatencyOptions = {}) {
  const bytes = Math.max(1, Math.min(sizeKb, 1024)) * 1024;
  const src = Buffer.alloc(bytes, 0xcd);
  const dst = Buffer.alloc(bytes);
  const latencies: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = now();
    src.copy(dst, 0, 0, bytes);
    latencies.push(now() - t0);
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? null;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? null;
  const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  return {
    available: latencies.length > 0,
    sizeKb: bytes / 1024,
    iterations,
    meanUs: mean * 1000,
    p50Us: p50 != null ? p50 * 1000 : null,
    p95Us: p95 != null ? p95 * 1000 : null,
    score: p50 != null ? 1 / p50 : null,
    workload: 'memory-copy-latency',
  };
}

export function runMemoryBandwidthTest(opts: CopyThroughputOptions & CopyLatencyOptions & {
  readonly throughput?: CopyThroughputOptions;
  readonly latency?: CopyLatencyOptions;
} = {}) {
  const throughput = measureCopyThroughput(opts.throughput ?? opts);
  const latency = measureCopyLatency(opts.latency ?? opts);
  return {
    available: throughput.available || latency.available,
    throughput,
    latency,
    score: throughput.mibPerSec ?? null,
  };
}
