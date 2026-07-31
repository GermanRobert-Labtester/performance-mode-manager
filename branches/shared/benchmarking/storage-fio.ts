// Controlled fio storage benchmark with safe temporary directories.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { commandAvailable, execFileAsync } from '../exec.js';
import { isJsonObject, safeJsonParse } from '../safe-json.js';
import type { BenchmarkExec } from './app-launch-bench.js';

const BENCH_PREFIX = 'pmm-bench-';
const MAX_SIZE = '128M';
const RUNTIME_SEC = 3;

export async function createSafeBenchDir({ tmpRoot = os.tmpdir() }: { readonly tmpRoot?: string } = {}): Promise<string> {
  const base = path.join(tmpRoot, `${BENCH_PREFIX}${process.pid}-${Date.now()}`);
  await fs.mkdir(base, { recursive: true, mode: 0o700 });
  return base;
}

export async function cleanupBenchDir(dir: unknown): Promise<void> {
  if (!dir || typeof dir !== 'string') return;
  if (!dir.includes(BENCH_PREFIX)) return;
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

export interface FioMetrics {
  readonly readIops: number | null;
  readonly readBwKb: number | null;
  readonly writeIops: number | null;
  readonly writeBwKb: number | null;
  readonly readLatNs: number | null;
  readonly writeLatNs: number | null;
}

function metric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseFioJson(text: unknown): FioMetrics | null {
  try {
    const parsed = safeJsonParse(String(text ?? ''), null, { label: 'fio output' });
    if (!isJsonObject(parsed) || !Array.isArray(parsed.jobs)) return null;
    const jobs = parsed.jobs.filter(isJsonObject);
    const first = jobs[0];
    const read = jobs.map(job => job.read).find(value => isJsonObject(value) && value.iops != null) ?? first?.read;
    const write = jobs.map(job => job.write).find(value => isJsonObject(value) && value.iops != null) ?? first?.write;
    const readRow = isJsonObject(read) ? read : {};
    const writeRow = isJsonObject(write) ? write : {};
    const readLatency = isJsonObject(readRow.lat_ns) ? readRow.lat_ns : {};
    const writeLatency = isJsonObject(writeRow.lat_ns) ? writeRow.lat_ns : {};
    return {
      readIops: metric(readRow.iops),
      readBwKb: metric(readRow.bw),
      writeIops: metric(writeRow.iops),
      writeBwKb: metric(writeRow.bw),
      readLatNs: metric(readLatency.mean),
      writeLatNs: metric(writeLatency.mean),
    };
  } catch {
    return null;
  }
}

export async function runStorageBench({
  execFn = execFileAsync,
  tmpRoot = os.tmpdir(),
  size = MAX_SIZE,
  runtimeSec = RUNTIME_SEC,
}: {
  readonly execFn?: BenchmarkExec;
  readonly tmpRoot?: string;
  readonly size?: string;
  readonly runtimeSec?: number;
} = {}) {
  const hasFio = await commandAvailable('fio', execFn);
  if (!hasFio) {
    return {
      available: false,
      tool: 'fio',
      note: 'fio not installed — install with: sudo dnf install fio',
    };
  }
  const dir = await createSafeBenchDir({ tmpRoot });
  try {
    const common = [
      '--directory', dir,
      '--size', size,
      '--bs', '1M',
      '--iodepth', '4',
      '--runtime', String(runtimeSec),
      '--time_based',
      '--output-format', 'json',
      '--group_reporting',
    ];
    const [readOut, writeOut] = await Promise.all([
      execFn('fio', ['--name=pmm-read', '--rw=read', ...common], { timeout: (runtimeSec + 8) * 1000, maxBuffer: 2 * 1024 * 1024 }),
      execFn('fio', ['--name=pmm-write', '--rw=write', ...common], { timeout: (runtimeSec + 8) * 1000, maxBuffer: 2 * 1024 * 1024 }),
    ]);
    const read = parseFioJson(readOut.stdout ?? '');
    const write = parseFioJson(writeOut.stdout ?? '');
    const readBwMib = read?.readBwKb != null ? read.readBwKb / 1024 : null;
    const writeBwMib = write?.writeBwKb != null ? write.writeBwKb / 1024 : null;
    return {
      available: !!(read || write),
      tool: 'fio',
      directory: dir,
      read,
      write,
      readBwMib,
      writeBwMib,
      score: readBwMib,
      workload: 'storage-fio',
    };
  } catch (error: unknown) {
    return {
      available: false,
      tool: 'fio',
      directory: dir,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await cleanupBenchDir(dir);
  }
}
