// Optional stress-ng / benchmark harness with before/after comparison.
import { commandAvailable } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import {
  BenchmarkSuiteService,
  normalizeBenchmarkSuite,
  type BenchmarkRun,
  type BenchmarkRunnerOptions,
} from '../benchmarking/benchmark-suite-service.js';
import { isJsonObject } from '../safe-json.js';

const HISTORY_FILE = path.join(os.homedir(), '.config', 'performance-mode-manager', 'benchmark-history.json');

export interface StressNgMetrics {
  readonly cpuPercent: number | null;
  readonly opsPerSec: number | null;
}

// Canonical parser lives with the suite (brief + real --metrics table forms).
export { parseStressNgMetrics } from '../benchmarking/benchmark-suite-service.js';

export function compareBenchmarkRuns(
  before: { readonly opsPerSec?: number | null } | null | undefined,
  after: { readonly opsPerSec?: number | null } | null | undefined,
) {
  if (!before?.opsPerSec || !after?.opsPerSec) return null;
  const deltaOps = after.opsPerSec - before.opsPerSec;
  const deltaPct = before.opsPerSec > 0 ? (deltaOps / before.opsPerSec) * 100 : null;
  return { deltaOps, deltaPct, improved: deltaOps > 0 };
}

export class BenchmarkService {
  readonly suite: BenchmarkSuiteService;

  constructor({ suite = new BenchmarkSuiteService() }: { readonly suite?: BenchmarkSuiteService } = {}) {
    this.suite = suite;
  }

  async loadHistory(): Promise<BenchmarkRun[]> {
    const suiteHistory = await this.suite.loadHistory().catch(() => []);
    if (suiteHistory.length) return suiteHistory;
    try {
      const raw = await fs.readFile(HISTORY_FILE, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!isJsonObject(parsed) || !Array.isArray(parsed.runs)) return [];
      return parsed.runs.flatMap((value): BenchmarkRun[] => {
        if (!isJsonObject(value)
          || typeof value.id !== 'string'
          || typeof value.label !== 'string'
          || typeof value.timestamp !== 'number') return [];
        const compositeScore = typeof value.compositeScore === 'number' ? value.compositeScore : null;
        const score = typeof value.score === 'number' ? value.score : null;
        const opsPerSec = typeof value.opsPerSec === 'number' ? value.opsPerSec : null;
        return [{
          id: value.id,
          label: value.label,
          timestamp: value.timestamp,
          suite: normalizeBenchmarkSuite(value.suite),
          compositeScore,
          score,
          opsPerSec,
          available: value.available === true,
        }];
      });
    } catch {
      return [];
    }
  }

  async saveRun(run: BenchmarkRun): Promise<BenchmarkRun> {
    if (this.suite.saveRun) return this.suite.saveRun(run);
    const runs = await this.loadHistory();
    runs.push(run);
    await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true });
    await fs.writeFile(HISTORY_FILE, JSON.stringify({ runs: runs.slice(-20) }, null, 2));
    return run;
  }

  async runQuickSuite(label = 'quick') {
    const run = await this.suite.runQuickSuite(label);
    const tools = {
      stressNg: await commandAvailable('stress-ng'),
      phoronix: await commandAvailable('phoronix-test-suite'),
      geekbench: await commandAvailable('geekbench6') || await commandAvailable('geekbench'),
    };
    return {
      ...run,
      tools,
      comparison: run.comparison ?? compareBenchmarkRuns(
        { opsPerSec: run.suite?.stressNg?.opsPerSec ?? run.opsPerSec },
        { opsPerSec: run.opsPerSec },
      ),
      note: run.note ?? (!tools.stressNg
        ? 'Built-in CPU microbenchmark used; install stress-ng for external cross-check.'
        : null),
    };
  }

  async runFullSuite(
    label = 'full',
    opts: Omit<NonNullable<Parameters<BenchmarkSuiteService['runSuite']>[0]>, 'label'> = {},
  ) {
    return this.suite.runSuite({ label, ...opts });
  }

  async runVerificationSuite(label = 'verify') {
    return this.suite.runVerificationSuite(label);
  }

  async runProfileAb(opts: Parameters<BenchmarkSuiteService['runProfileAb']>[0] = {}) {
    return this.suite.runProfileAb(opts);
  }

  async runThermalSoak(opts: BenchmarkRunnerOptions = {}) {
    const result = await this.suite.runners.thermalSoak(opts);
    if (!isJsonObject(result)) {
      return { available: false, initialScore: null, postScore: null, deltaPct: null, message: 'Thermal soak unavailable' };
    }
    return {
      available: result.available !== false,
      initialScore: typeof result.initialScore === 'number' ? result.initialScore : null,
      postScore: typeof result.postScore === 'number' ? result.postScore : null,
      deltaPct: typeof result.deltaPct === 'number' ? result.deltaPct : null,
      message: typeof result.message === 'string' ? result.message : null,
    };
  }
}

export default new BenchmarkService();
