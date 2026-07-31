// Full benchmarking and verification suite orchestrator.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { commandAvailable, execFileAsync } from '../exec.js';
import type { BenchmarkExec } from './app-launch-bench.js';
import { warn as logWarn } from '../log.js';
import { cloneJsonRecord, isJsonObject, safeJsonParse, type JsonRecord } from '../safe-json.js';
import type { BenchmarkScore, OptimizationVerdictInput } from './verdict-engine.js';

export { parseStressNgMetrics } from './stress-ng-metrics.js';
import { parseStressNgMetrics } from './stress-ng-metrics.js';
import { runCpuMicrobench } from './cpu-microbench.js';
import { runMemoryBandwidthTest } from './memory-bandwidth.js';
import { runStorageBench } from './storage-fio.js';
import { runNetworkLatencyBench } from './network-latency.js';
import { runCompilationBench } from './compilation-bench.js';
import { runAppLaunchBench } from './app-launch-bench.js';
import { runThermalSoak } from './thermal-soak.js';
import { runProfileAbComparison } from './profile-ab-runner.js';
import { compareBenchmarkSessions, computeOptimizationVerdict } from './verdict-engine.js';
import { scoreConfidence } from './statistics.js';

const HISTORY_FILE = path.join(os.homedir(), '.config', 'performance-mode-manager', 'benchmark-suite-history.json');

const SUITE_KEYS = Object.freeze([
  'cpu', 'memory', 'storage', 'network', 'compilation', 'appLaunch', 'thermalSoak', 'stressNg',
] as const);
export type SuiteKey = (typeof SUITE_KEYS)[number];
type RunnerKey = Exclude<SuiteKey, 'stressNg'>;

export interface BenchmarkRunnerOptions {
  readonly durationMs?: number;
  readonly workloads?: readonly ('integer' | 'float' | 'compression' | 'hashing')[];
  readonly sizeMb?: number;
  readonly iterations?: number;
  readonly runtimeSec?: number;
  readonly remoteHosts?: readonly string[];
  readonly dnsHost?: string;
  readonly tmpRoot?: string;
  readonly jobs?: number | null;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly warmupRuns?: number;
  readonly soakDurationMs?: number;
  readonly microbenchDurationMs?: number;
}

export type BenchmarkRunner = (options?: BenchmarkRunnerOptions) => unknown | Promise<unknown>;
export type BenchmarkRunners = Record<RunnerKey, BenchmarkRunner>;

export type BenchmarkMetric = JsonRecord & {
  readonly available?: boolean;
  readonly score?: number | null;
  readonly compositeOpsPerSec?: number | null;
  readonly opsPerSec?: number | null;
  readonly postScore?: number | null;
  readonly readBwMib?: number | null;
  readonly throughput?: JsonRecord & { readonly mibPerSec?: number | null };
};

export interface BenchmarkSuite {
  readonly cpu?: BenchmarkMetric;
  readonly memory?: BenchmarkMetric;
  readonly storage?: BenchmarkMetric;
  readonly network?: BenchmarkMetric;
  readonly compilation?: BenchmarkMetric;
  readonly appLaunch?: BenchmarkMetric;
  readonly thermalSoak?: BenchmarkMetric;
  readonly stressNg?: BenchmarkMetric;
}

export interface BenchmarkRun extends BenchmarkScore {
  readonly id: string;
  readonly label: string;
  readonly timestamp: number;
  readonly suite: BenchmarkSuite;
  readonly available: boolean;
}

function valueAt(value: unknown, pathParts: readonly string[]): unknown {
  let current = value;
  for (const part of pathParts) current = isJsonObject(current) ? current[part] : undefined;
  return current;
}

function numberAt(value: unknown, ...pathParts: string[]): number | null {
  const result = valueAt(value, pathParts);
  return typeof result === 'number' && Number.isFinite(result) ? result : null;
}

function normalizeMetric(value: unknown): BenchmarkMetric | null {
  const record = cloneJsonRecord(value);
  if (!record) return null;
  const throughput = cloneJsonRecord(record.throughput);
  return {
    ...record,
    ...(typeof record.available === 'boolean' ? { available: record.available } : {}),
    ...(numberAt(record, 'score') !== null ? { score: numberAt(record, 'score') } : {}),
    ...(numberAt(record, 'compositeOpsPerSec') !== null ? { compositeOpsPerSec: numberAt(record, 'compositeOpsPerSec') } : {}),
    ...(numberAt(record, 'opsPerSec') !== null ? { opsPerSec: numberAt(record, 'opsPerSec') } : {}),
    ...(numberAt(record, 'postScore') !== null ? { postScore: numberAt(record, 'postScore') } : {}),
    ...(numberAt(record, 'readBwMib') !== null ? { readBwMib: numberAt(record, 'readBwMib') } : {}),
    ...(throughput ? { throughput: { ...throughput, mibPerSec: numberAt(throughput, 'mibPerSec') } } : {}),
  };
}

export function normalizeBenchmarkSuite(value: unknown): BenchmarkSuite {
  const row = isJsonObject(value) ? value : {};
  const suite: { -readonly [K in keyof BenchmarkSuite]?: BenchmarkMetric } = {};
  for (const key of SUITE_KEYS) {
    const metric = normalizeMetric(row[key]);
    if (metric) suite[key] = metric;
  }
  return suite;
}

export function computeCompositeScore(suite: unknown = {}): number | null {
  const weights: number[] = [];
  const scores: number[] = [];
  const push = (score: number | null, weight = 1) => {
    if (score !== null) {
      scores.push(score * weight);
      weights.push(weight);
    }
  };
  push(numberAt(suite, 'cpu', 'compositeOpsPerSec'), 2);
  push(numberAt(suite, 'memory', 'throughput', 'mibPerSec'), 1);
  push(numberAt(suite, 'storage', 'readBwMib'), 0.5);
  push(numberAt(suite, 'network', 'score'), 0.5);
  push(numberAt(suite, 'compilation', 'score'), 1);
  push(numberAt(suite, 'appLaunch', 'score'), 0.5);
  push(numberAt(suite, 'thermalSoak', 'postScore'), 1);
  push(numberAt(suite, 'stressNg', 'opsPerSec'), 1);
  if (!weights.length) return null;
  const totalW = weights.reduce((a, b) => a + b, 0);
  return scores.reduce((a, b) => a + b, 0) / totalW;
}

export class BenchmarkSuiteService {
  readonly execFn: BenchmarkExec;
  readonly historyFile: string;
  readonly runners: BenchmarkRunners;

  constructor({
    execFn = execFileAsync,
    historyFile = HISTORY_FILE,
    runners = {},
  }: {
    readonly execFn?: BenchmarkExec;
    readonly historyFile?: string;
    readonly runners?: Partial<BenchmarkRunners>;
  } = {}) {
    this.execFn = execFn;
    this.historyFile = historyFile;
    this.runners = {
      cpu: (opts = {}) => runCpuMicrobench(opts),
      memory: (opts = {}) => runMemoryBandwidthTest(opts),
      storage: (opts = {}) => runStorageBench({ execFn, ...opts }),
      network: (opts = {}) => runNetworkLatencyBench({ execFn, ...opts }),
      compilation: (opts = {}) => runCompilationBench({ execFn, ...opts }),
      appLaunch: (opts = {}) => runAppLaunchBench({ execFn, ...opts }),
      thermalSoak: (opts = {}) => runThermalSoak(opts),
      ...runners,
    };
  }

  async loadHistory(): Promise<BenchmarkRun[]> {
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      const parsed = safeJsonParse(raw, null, { label: this.historyFile });
      const runs = isJsonObject(parsed) && Array.isArray(parsed.runs) ? parsed.runs : [];
      return runs.flatMap(value => {
        const row = cloneJsonRecord(value);
        if (!row || typeof row.id !== 'string' || typeof row.label !== 'string' || typeof row.timestamp !== 'number') return [];
        return [{
          id: row.id,
          label: row.label,
          timestamp: row.timestamp,
          suite: normalizeBenchmarkSuite(row.suite),
          compositeScore: numberAt(row, 'compositeScore'),
          score: numberAt(row, 'score'),
          opsPerSec: numberAt(row, 'opsPerSec'),
          available: row.available === true,
        }];
      });
    } catch {
      return [];
    }
  }

  async saveRun(run: BenchmarkRun): Promise<BenchmarkRun> {
    const runs = await this.loadHistory();
    runs.push(run);
    await fs.mkdir(path.dirname(this.historyFile), { recursive: true });
    await fs.writeFile(this.historyFile, JSON.stringify({ runs: runs.slice(-30) }, null, 2));
    return run;
  }

  async runStressNgQuick() {
    const has = await commandAvailable('stress-ng', this.execFn);
    if (!has) return { available: false, tool: 'stress-ng' };
    try {
      const { stdout } = await this.execFn('stress-ng', [
        '--cpu', '1', '--timeout', '4s', '--metrics-brief', '--no-rand-seed',
      ], { timeout: 12_000, maxBuffer: 512 * 1024 });
      const metrics = parseStressNgMetrics(stdout);
      return { available: !!metrics, ...metrics, tool: 'stress-ng' };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn('stress-ng run failed:', message);
      return { available: false, tool: 'stress-ng', error: message };
    }
  }

  async runSuite({
    label = 'full',
    include = SUITE_KEYS,
    appLaunch = { command: 'true', args: [] },
    network = {},
    skipSlow = false,
  }: {
    readonly label?: string;
    readonly include?: readonly SuiteKey[];
    readonly appLaunch?: BenchmarkRunnerOptions;
    readonly network?: BenchmarkRunnerOptions;
    readonly skipSlow?: boolean;
  } = {}) {
    const timestamp = Date.now();
    const id = `${timestamp}`;
    const tasks: Partial<Record<SuiteKey, unknown | Promise<unknown>>> = {};

    if (include.includes('cpu')) tasks.cpu = this.runners.cpu({ durationMs: 350 });
    if (include.includes('memory')) tasks.memory = this.runners.memory({ sizeMb: 32, iterations: 3 });
    if (include.includes('storage') && !skipSlow) {
      tasks.storage = this.runners.storage({ runtimeSec: 2 });
    }
    if (include.includes('network') && !skipSlow) {
      tasks.network = this.runners.network(network);
    }
    if (include.includes('compilation') && !skipSlow) {
      tasks.compilation = this.runners.compilation();
    }
    if (include.includes('appLaunch')) {
      tasks.appLaunch = this.runners.appLaunch(appLaunch);
    }
    if (include.includes('thermalSoak') && !skipSlow) {
      tasks.thermalSoak = this.runners.thermalSoak({ soakDurationMs: 8000, microbenchDurationMs: 250 });
    }
    if (include.includes('stressNg')) {
      tasks.stressNg = this.runStressNgQuick();
    }

    const keys = Object.keys(tasks).filter((key): key is SuiteKey => SUITE_KEYS.some(candidate => candidate === key));
    const settled = await Promise.all(keys.map(async key => {
      try {
        const value = await tasks[key];
        return [key, value] as const;
      } catch (error: unknown) {
        return [key, { available: false, error: error instanceof Error ? error.message : String(error) }] as const;
      }
    }));
    const suite = normalizeBenchmarkSuite(Object.fromEntries(settled));
    const compositeScore = computeCompositeScore(suite);
    const run: BenchmarkRun = {
      id,
      label,
      timestamp,
      suite,
      compositeScore,
      score: compositeScore,
      available: compositeScore != null,
      opsPerSec: numberAt(suite, 'stressNg', 'opsPerSec') ?? numberAt(suite, 'cpu', 'compositeOpsPerSec') ?? compositeScore,
    };
    await this.saveRun(run);
    const history = await this.loadHistory();
    const previous = history.length > 1 ? history[history.length - 2] : null;
    const comparison = previous
      ? compareBenchmarkSessions(previous, run, {
        beforeSamples: [previous.compositeScore].filter((value): value is number => typeof value === 'number' && Number.isFinite(value)),
        afterSamples: [run.compositeScore].filter((value): value is number => typeof value === 'number' && Number.isFinite(value)),
      })
      : null;
    return {
      ...run,
      comparison,
      stressNg: suite.stressNg,
      note: valueAt(suite, ['stressNg', 'available']) !== true && valueAt(suite, ['cpu', 'available']) !== true
        ? 'No CPU benchmark available.'
        : null,
    };
  }

  async runQuickSuite(label = 'quick') {
    return this.runSuite({
      label,
      include: ['cpu', 'memory', 'stressNg'],
      skipSlow: true,
    });
  }

  async runVerificationSuite(label = 'verify') {
    return this.runSuite({
      label,
      include: ['cpu', 'memory', 'thermalSoak', 'stressNg'],
      skipSlow: false,
    });
  }

  async runProfileAb(options: Parameters<typeof runProfileAbComparison>[0] = {}) {
    return runProfileAbComparison({
      ...options,
      runBenchmarkFn: async ctx => this.runQuickSuite(`ab-${ctx.profile}-${ctx.round}`),
    });
  }

  compareRuns(before: BenchmarkScore, after: BenchmarkScore, context: Parameters<typeof compareBenchmarkSessions>[2] = {}) {
    return compareBenchmarkSessions(before, after, context);
  }

  scoreConfidence(before: readonly unknown[] | BenchmarkScore, after: readonly unknown[] | BenchmarkScore) {
    const b = Array.isArray(before) ? before : [numberAt(before, 'compositeScore') ?? numberAt(before, 'score')].filter((value): value is number => value !== null);
    const a = Array.isArray(after) ? after : [numberAt(after, 'compositeScore') ?? numberAt(after, 'score')].filter((value): value is number => value !== null);
    return scoreConfidence(b, a);
  }

  interpretComparison(before: BenchmarkScore, after: BenchmarkScore, metrics: Parameters<typeof compareBenchmarkSessions>[2] = {}) {
    return compareBenchmarkSessions(before, after, metrics);
  }

  verdict(input: OptimizationVerdictInput) {
    return computeOptimizationVerdict(input);
  }
}

export default new BenchmarkSuiteService();
