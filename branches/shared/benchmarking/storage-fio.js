// Controlled fio storage benchmark with safe temporary directories.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';

const BENCH_PREFIX = 'pmm-bench-';
const MAX_SIZE = '128M';
const RUNTIME_SEC = 3;

export async function createSafeBenchDir({ tmpRoot = os.tmpdir() } = {}) {
  const base = path.join(tmpRoot, `${BENCH_PREFIX}${process.pid}-${Date.now()}`);
  await fs.mkdir(base, { recursive: true, mode: 0o700 });
  return base;
}

export async function cleanupBenchDir(dir) {
  if (!dir || typeof dir !== 'string') return;
  if (!dir.includes(BENCH_PREFIX)) return;
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

export function parseFioJson(text) {
  try {
    const parsed = JSON.parse(String(text ?? ''));
    const jobs = parsed?.jobs ?? [];
    const read = jobs.find(j => j.read?.iops != null)?.read ?? jobs[0]?.read;
    const write = jobs.find(j => j.write?.iops != null)?.write ?? jobs[0]?.write;
    return {
      readIops: read?.iops ?? null,
      readBwKb: read?.bw ?? null,
      writeIops: write?.iops ?? null,
      writeBwKb: write?.bw ?? null,
      readLatNs: read?.lat_ns?.mean ?? null,
      writeLatNs: write?.lat_ns?.mean ?? null,
    };
  } catch {
    return null;
  }
}

export async function commandAvailable(binary, execFn = execFileAsync) {
  try {
    await execFn('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function runStorageBench({
  execFn = execFileAsync,
  tmpRoot = os.tmpdir(),
  size = MAX_SIZE,
  runtimeSec = RUNTIME_SEC,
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
    const read = parseFioJson(readOut.stdout);
    const write = parseFioJson(writeOut.stdout);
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
  } catch (error) {
    return {
      available: false,
      tool: 'fio',
      directory: dir,
      error: error?.message ?? String(error),
    };
  } finally {
    await cleanupBenchDir(dir);
  }
}