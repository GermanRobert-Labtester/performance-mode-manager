// Optional stress-ng / benchmark harness with before/after comparison.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { BenchmarkSuiteService } from '../benchmarking/benchmark-suite-service.js';

const HISTORY_FILE = path.join(os.homedir(), '.config', 'performance-mode-manager', 'benchmark-history.json');

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export function parseStressNgMetrics(text) {
  const cpuMatch = /cpu:?\s+([\d.]+)\s*%\s*(\d+\.?\d*)\s*ops\/s/i.exec(String(text ?? ''));
  if (!cpuMatch) return null;
  return {
    cpuPercent: Number.parseFloat(cpuMatch[1]),
    opsPerSec: Number.parseFloat(cpuMatch[2]),
  };
}

export function compareBenchmarkRuns(before, after) {
  if (!before?.opsPerSec || !after?.opsPerSec) return null;
  const deltaOps = after.opsPerSec - before.opsPerSec;
  const deltaPct = before.opsPerSec > 0 ? (deltaOps / before.opsPerSec) * 100 : null;
  return { deltaOps, deltaPct, improved: deltaOps > 0 };
}

export class BenchmarkService {
  constructor({ suite = new BenchmarkSuiteService() } = {}) {
    this.suite = suite;
  }

  async loadHistory() {
    const suiteHistory = await this.suite.loadHistory().catch(() => []);
    if (suiteHistory.length) return suiteHistory;
    try {
      const raw = await fs.readFile(HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.runs) ? parsed.runs : [];
    } catch {
      return [];
    }
  }

  async saveRun(run) {
    if (this.suite?.saveRun) return this.suite.saveRun(run);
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

  async runFullSuite(label = 'full', opts = {}) {
    return this.suite.runSuite({ label, ...opts });
  }

  async runVerificationSuite(label = 'verify') {
    return this.suite.runVerificationSuite(label);
  }

  async runProfileAb(opts = {}) {
    return this.suite.runProfileAb(opts);
  }

  async runThermalSoak(opts = {}) {
    return this.suite.runners.thermalSoak(opts);
  }
}

export default new BenchmarkService();