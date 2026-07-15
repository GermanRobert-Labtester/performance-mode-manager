// Optional stress-ng / benchmark harness with before/after comparison.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { warn as logWarn } from '../log.js';

const execFileAsync = promisify(execFile);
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
  async loadHistory() {
    try {
      const raw = await fs.readFile(HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.runs) ? parsed.runs : [];
    } catch {
      return [];
    }
  }

  async saveRun(run) {
    const runs = await this.loadHistory();
    runs.push(run);
    await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true });
    await fs.writeFile(HISTORY_FILE, JSON.stringify({ runs: runs.slice(-20) }, null, 2));
    return run;
  }

  async runQuickSuite(label = 'quick') {
    const timestamp = Date.now();
    const tools = {
      stressNg: await commandAvailable('stress-ng'),
      phoronix: await commandAvailable('phoronix-test-suite'),
      geekbench: await commandAvailable('geekbench6') || await commandAvailable('geekbench'),
    };
    let stress = null;
    if (tools.stressNg) {
      try {
        const { stdout } = await execFileAsync('stress-ng', [
          '--cpu', '1', '--timeout', '4s', '--metrics-brief', '--no-rand-seed',
        ], { timeout: 12_000, maxBuffer: 512 * 1024 });
        stress = parseStressNgMetrics(stdout);
      } catch (error) {
        logWarn('stress-ng run failed:', error?.message || error);
      }
    }
    const run = {
      id: `${timestamp}`,
      label,
      timestamp,
      tools,
      stressNg: stress,
      score: stress?.opsPerSec ?? null,
      available: !!stress,
    };
    await this.saveRun(run);
    const history = await this.loadHistory();
    const previous = history.length > 1 ? history[history.length - 2] : null;
    return {
      ...run,
      comparison: compareBenchmarkRuns(previous, run),
      note: !tools.stressNg
        ? 'stress-ng not installed — install with: sudo dnf install stress-ng'
        : (!tools.phoronix ? 'phoronix-test-suite not installed (optional).' : null),
    };
  }
}

export default new BenchmarkService();