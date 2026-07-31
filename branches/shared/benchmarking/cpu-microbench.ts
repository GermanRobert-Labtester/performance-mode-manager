// Built-in CPU microbenchmark — integer, float, compression, and hashing workloads.

import { createHash } from 'crypto';
import { gzipSync } from 'zlib';

const SAMPLE_PAYLOAD = Buffer.alloc(4096, 0x5a);

export interface MicrobenchOptions { readonly durationMs?: number; readonly now?: () => number }
export interface MicrobenchResult {
  readonly ops: number;
  readonly opsPerSec: number;
  readonly elapsedMs: number;
  readonly workload: string;
  readonly sink?: string | number;
}
export type CpuWorkload = 'integer' | 'float' | 'compression' | 'hashing';

export function runIntegerBench({ durationMs = 400, now = () => performance.now() }: MicrobenchOptions = {}): MicrobenchResult {
  const deadline = now() + durationMs;
  let ops = 0;
  let acc = 1;
  while (now() < deadline) {
    acc = (acc * 1664525 + 1013904223) >>> 0;
    acc ^= acc << 13;
    acc ^= acc >>> 17;
    acc ^= acc << 5;
    ops += 1;
  }
  const elapsed = durationMs;
  return { ops, opsPerSec: (ops / elapsed) * 1000, elapsedMs: elapsed, workload: 'integer' };
}

export function runFloatBench({ durationMs = 400, now = () => performance.now() }: MicrobenchOptions = {}): MicrobenchResult {
  const deadline = now() + durationMs;
  let ops = 0;
  let x = 1.0001;
  while (now() < deadline) {
    x = Math.sin(x) * Math.cos(x) + Math.sqrt(Math.abs(x) + 0.001);
    x = Math.log(Math.abs(x) + 1.001) + Math.exp(x % 3);
    ops += 1;
  }
  const elapsed = durationMs;
  return { ops, opsPerSec: (ops / elapsed) * 1000, elapsedMs: elapsed, workload: 'float', sink: x };
}

export function runCompressionBench({ durationMs = 400, now = () => performance.now() }: MicrobenchOptions = {}): MicrobenchResult {
  const deadline = now() + durationMs;
  let ops = 0;
  while (now() < deadline) {
    gzipSync(SAMPLE_PAYLOAD);
    ops += 1;
  }
  const elapsed = durationMs;
  return { ops, opsPerSec: (ops / elapsed) * 1000, elapsedMs: elapsed, workload: 'compression' };
}

export function runHashingBench({ durationMs = 400, now = () => performance.now() }: MicrobenchOptions = {}): MicrobenchResult {
  const deadline = now() + durationMs;
  let ops = 0;
  let seed = 'pmm-bench';
  while (now() < deadline) {
    seed = createHash('sha256').update(seed).digest('hex');
    ops += 1;
  }
  const elapsed = durationMs;
  return { ops, opsPerSec: (ops / elapsed) * 1000, elapsedMs: elapsed, workload: 'hashing', sink: seed.slice(0, 8) };
}

export function runCpuMicrobench({
  durationMs = 400,
  workloads = ['integer', 'float', 'compression', 'hashing'],
  now = () => performance.now(),
}: MicrobenchOptions & { readonly workloads?: readonly CpuWorkload[] } = {}) {
  const runners: Readonly<Record<CpuWorkload, (options?: MicrobenchOptions) => MicrobenchResult>> = {
    integer: runIntegerBench,
    float: runFloatBench,
    compression: runCompressionBench,
    hashing: runHashingBench,
  };
  const results: Partial<Record<CpuWorkload, MicrobenchResult>> = {};
  let totalOps = 0;
  for (const key of workloads) {
    const fn = runners[key];
    if (!fn) continue;
    const row = fn({ durationMs, now });
    results[key] = row;
    totalOps += row.ops;
  }
  const resultRows = Object.values(results);
  const compositeOpsPerSec = resultRows.length
    ? resultRows.reduce((sum, result) => sum + result.opsPerSec, 0) / resultRows.length
    : null;
  return {
    available: Object.keys(results).length > 0,
    durationMs,
    workloads: results,
    compositeOpsPerSec,
    totalOps,
    score: compositeOpsPerSec,
  };
}
