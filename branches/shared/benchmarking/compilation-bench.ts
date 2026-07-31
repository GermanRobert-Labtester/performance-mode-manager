// Compilation benchmark — representative parallel build in a safe temp workspace.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { commandAvailable, execFileAsync } from '../exec.js';
import { createSafeBenchDir, cleanupBenchDir } from './storage-fio.js';
import type { BenchmarkExec } from './app-launch-bench.js';

const C_SOURCE = `#include <stdio.h>
int work(int n) {
  int s = 0;
  for (int i = 0; i < n; i++) s += (i * 31) ^ (n - i);
  return s;
}
int main(void) {
  int acc = 0;
  for (int j = 0; j < 2000; j++) acc += work(j % 500 + 1);
  printf("%d\\n", acc);
  return 0;
}
`;

export async function scaffoldCompileProject(dir: string, { fileCount = 6 }: { readonly fileCount?: number } = {}) {
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  const sources = [];
  for (let i = 0; i < fileCount; i += 1) {
    const file = path.join(dir, 'src', `mod${i}.c`);
    await fs.writeFile(file, C_SOURCE.replace('work', `work_${i}`), 'utf8');
    sources.push(file);
  }
  const makefile = [
    `CC ?= gcc`,
    `CFLAGS ?= -O2 -std=c11`,
    `OBJS = ${sources.map(s => path.basename(s).replace('.c', '.o')).join(' ')}`,
    `all: app`,
    `app: $(OBJS)`,
    `\t$(CC) $(CFLAGS) -o $@ $(OBJS)`,
    ...sources.map(s => {
      const base = path.basename(s);
      return `${base.replace('.c', '.o')}: src/${base}\n\t$(CC) $(CFLAGS) -c -o $@ src/${base}`;
    }),
    `clean:\n\trm -f app src/*.o`,
    '',
  ].join('\n');
  await fs.writeFile(path.join(dir, 'Makefile'), makefile, 'utf8');
  return { dir, sources };
}

export async function runCompilationBench({
  execFn = execFileAsync,
  tmpRoot = os.tmpdir(),
  jobs = null,
}: {
  readonly execFn?: BenchmarkExec;
  readonly tmpRoot?: string;
  readonly jobs?: number | null;
} = {}) {
  const hasMake = await commandAvailable('make', execFn);
  const hasGcc = await commandAvailable('gcc', execFn);
  if (!hasMake || !hasGcc) {
    return {
      available: false,
      tool: 'make/gcc',
      note: 'make and gcc required for compilation benchmark',
    };
  }
  const dir = await createSafeBenchDir({ tmpRoot });
  try {
    await scaffoldCompileProject(dir);
    const cpuCount = os.cpus()?.length ?? 2;
    const j = jobs ?? Math.max(1, Math.min(cpuCount, 8));
    const t0 = performance.now();
    await execFn('make', ['-C', dir, `-j${j}`, 'clean', 'all'], {
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const elapsedMs = performance.now() - t0;
    return {
      available: true,
      tool: 'make/gcc',
      directory: dir,
      jobs: j,
      elapsedMs,
      score: elapsedMs > 0 ? 1000 / elapsedMs : null,
      workload: 'compilation',
    };
  } catch (error: unknown) {
    return {
      available: false,
      tool: 'make/gcc',
      directory: dir,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await cleanupBenchDir(dir);
  }
}
