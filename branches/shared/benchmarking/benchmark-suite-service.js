// Full benchmarking and verification suite orchestrator.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { warn as logWarn } from '../log.js';
export function parseStressNgMetrics(text) {
  const cpuMatch = /cpu:?\s+([\d.]+)\s*%\s*(\d+\.?\d*)\s*ops\/s/i.exec(String(text ?? ''));
  if (!cpuMatch) return null;
  return {
    cpuPercent: Number.parseFloat(cpuMatch[1]),
    opsPerSec: Number.parseFloat(cpuMatch[2]),
  };
}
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
]);

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export function computeCompositeScore(suite = {}) {
  const weights = [];
  const scores = [];
  const push = (score, weight = 1) => {
    if (Number.isFinite(score)) {
      scores.push(score * weight);
      weights.push(weight);
    }
  };
  push(suite.cpu?.compositeOpsPerSec, 2);
  push(suite.memory?.throughput?.mibPerSec, 1);
  push(suite.storage?.readBwMib, 0.5);
  push(suite.network?.score, 0.5);
  push(suite.compilation?.score, 1);
  push(suite.appLaunch?.score, 0.5);
  push(suite.thermalSoak?.postScore, 1);
  push(suite.stressNg?.opsPerSec, 1);
  if (!weights.length) return null;
  const totalW = weights.reduce((a, b) => a + b, 0);
  return scores.reduce((a, b) => a + b, 0) / totalW;
}

export class BenchmarkSuiteService {
  constructor({
    execFn = execFileAsync,
    historyFile = HISTORY_FILE,
    runners = {},
  } = {}) {
    this.execFn = execFn;
    this.historyFile = historyFile;
    this.runners = {
      cpu: opts => runCpuMicrobench(opts),
      memory: opts => runMemoryBandwidthTest(opts),
      storage: opts => runStorageBench({ execFn, ...opts }),
      network: opts => runNetworkLatencyBench({ execFn, ...opts }),
      compilation: opts => runCompilationBench({ execFn, ...opts }),
      appLaunch: opts => runAppLaunchBench({ execFn, ...opts }),
      thermalSoak: opts => runThermalSoak(opts),
      ...runners,
    };
  }

  async loadHistory() {
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.runs) ? parsed.runs : [];
    } catch {
      return [];
    }
  }

  async saveRun(run) {
    const runs = await this.loadHistory();
    runs.push(run);
    await fs.mkdir(path.dirname(this.historyFile), { recursive: true });
    await fs.writeFile(this.historyFile, JSON.stringify({ runs: runs.slice(-30) }, null, 2));
    return run;
  }

  async runStressNgQuick() {
    const has = await commandAvailable('stress-ng');
    if (!has) return { available: false, tool: 'stress-ng' };
    try {
      const { stdout } = await this.execFn('stress-ng', [
        '--cpu', '1', '--timeout', '4s', '--metrics-brief', '--no-rand-seed',
      ], { timeout: 12_000, maxBuffer: 512 * 1024 });
      const metrics = parseStressNgMetrics(stdout);
      return { available: !!metrics, ...metrics, tool: 'stress-ng' };
    } catch (error) {
      logWarn('stress-ng run failed:', error?.message || error);
      return { available: false, tool: 'stress-ng', error: error?.message };
    }
  }

  async runSuite({
    label = 'full',
    include = SUITE_KEYS,
    appLaunch = { command: 'true', args: [] },
    network = {},
    skipSlow = false,
  } = {}) {
    const timestamp = Date.now();
    const id = `${timestamp}`;
    const tasks = {};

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

    const keys = Object.keys(tasks);
    const settled = await Promise.all(keys.map(async key => {
      try {
        const value = await tasks[key];
        return [key, value];
      } catch (error) {
        return [key, { available: false, error: error?.message ?? String(error) }];
      }
    }));
    const suite = Object.fromEntries(settled);
    const compositeScore = computeCompositeScore(suite);
    const run = {
      id,
      label,
      timestamp,
      suite,
      compositeScore,
      score: compositeScore,
      available: compositeScore != null,
      opsPerSec: suite.stressNg?.opsPerSec ?? suite.cpu?.compositeOpsPerSec ?? compositeScore,
    };
    await this.saveRun(run);
    const history = await this.loadHistory();
    const previous = history.length > 1 ? history[history.length - 2] : null;
    const comparison = previous
      ? compareBenchmarkSessions(previous, run, {
        beforeSamples: [previous.compositeScore].filter(Number.isFinite),
        afterSamples: [run.compositeScore].filter(Number.isFinite),
      })
      : null;
    return {
      ...run,
      comparison,
      stressNg: suite.stressNg,
      note: !suite.stressNg?.available && !suite.cpu?.available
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

  async runProfileAb(options = {}) {
    return runProfileAbComparison({
      ...options,
      runBenchmarkFn: async ctx => this.runQuickSuite(`ab-${ctx.profile}-${ctx.round}`),
    });
  }

  compareRuns(before, after, context = {}) {
    return compareBenchmarkSessions(before, after, context);
  }

  scoreConfidence(before, after) {
    const b = Array.isArray(before) ? before : [before?.compositeScore ?? before?.score].filter(Number.isFinite);
    const a = Array.isArray(after) ? after : [after?.compositeScore ?? after?.score].filter(Number.isFinite);
    return scoreConfidence(b, a);
  }

  interpretComparison(before, after, metrics = {}) {
    return compareBenchmarkSessions(before, after, metrics);
  }

  verdict(input) {
    return computeOptimizationVerdict(input);
  }
}

export default new BenchmarkSuiteService();