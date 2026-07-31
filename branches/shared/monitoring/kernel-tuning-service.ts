// Kernel config detection, scheduler tunables, simplified KconfigTune loop.
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import path from 'path';
import os from 'os';
import { gunzipSync } from 'zlib';
import { assertSafeSystemPath } from '../safe-path.js';
import benchmarkService from '../reporting/benchmark-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  parseKernelConfigText,
  detectPreemptionModel,
  recommendPreemption,
  generateKernelConfigDiff,
  SCHEDULER_TUNABLES,
  validateSchedulerValue,
  planKconfigTuneIteration,
  COMPILER_FLAG_GUIDE,
  KCONFIG_TUNE_CANDIDATES,
  type KconfigTuneCandidate,
  type KconfigTuneHistory,
  type SchedulerTunable,
} from './kernel-tuning-intelligence.js';
import {
  cloneJsonRecord,
  isJsonObject,
  readJsonFileSync,
  type JsonRecord,
} from '../safe-json.js';
import { rmBestEffort } from '../fs-best-effort.js';

const HISTORY_FILE = path.join(os.homedir(), '.config', 'performance-mode-manager', 'kconfig-tune-history.json');

export interface KconfigTuneRun extends KconfigTuneHistory {
  timestamp: number;
  candidateKey: string;
  category: KconfigTuneCandidate['category'];
  score: number | null;
  benchmark: JsonRecord;
}

export interface KconfigTuneState {
  runs: KconfigTuneRun[];
}

export type SchedulerTunableSnapshot = SchedulerTunable & (
  | { current: string | number }
  | { current: null; unavailable: true }
);

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function benchmarkScore(value: unknown): number | null {
  if (!isJsonObject(value)) return null;
  return finiteNumber(value.score) ?? finiteNumber(value.opsPerSec);
}

function normalizeBenchmark(value: unknown): JsonRecord {
  return cloneJsonRecord(value, {
    maxDepth: 8,
    maxNodes: 2_048,
    maxStringLength: 16_384,
  }) ?? {};
}

export function parseKconfigTuneHistory(value: unknown): KconfigTuneState {
  if (!isJsonObject(value) || !Array.isArray(value.runs)) return { runs: [] };

  const runs: KconfigTuneRun[] = [];
  for (const row of value.runs.slice(-100)) {
    if (!isJsonObject(row)) continue;
    const candidate = KCONFIG_TUNE_CANDIDATES.find(item => item.key === row.candidateKey);
    const timestamp = finiteNumber(row.timestamp);
    if (!candidate || timestamp === null || timestamp < 0) continue;
    runs.push({
      timestamp,
      candidateKey: candidate.key,
      category: candidate.category,
      score: finiteNumber(row.score),
      benchmark: normalizeBenchmark(row.benchmark),
    });
  }
  return { runs };
}

function loadTuneHistory(): KconfigTuneState {
  const stored = readJsonFileSync(
    readFileSync,
    HISTORY_FILE,
    { runs: [] },
    { label: 'kconfig-tune-history' },
  );
  return parseKconfigTuneHistory(stored);
}

async function saveTuneHistory(state: KconfigTuneState): Promise<void> {
  const directory = path.dirname(HISTORY_FILE);
  await fs.mkdir(directory, { recursive: true });
  const temporaryDirectory = await fs.mkdtemp(path.join(directory, '.kconfig-tune-'));
  const temporaryFile = path.join(temporaryDirectory, 'history.json');
  try {
    await fs.writeFile(temporaryFile, JSON.stringify(state, null, 2), { mode: 0o600 });
    await fs.rename(temporaryFile, HISTORY_FILE);
  } finally {
    await rmBestEffort(temporaryDirectory);
  }
}

export class KernelTuningService {
  async readKernelConfig(): Promise<{
    available: boolean;
    text: string;
    options: Record<string, string>;
  }> {
    try {
      const gz = await fs.readFile('/proc/config.gz');
      const text = gunzipSync(gz).toString('utf8');
      return { available: true, text, options: parseKernelConfigText(text) };
    } catch {
      return { available: false, text: '', options: {} };
    }
  }

  async readSchedulerTunables(): Promise<SchedulerTunableSnapshot[]> {
    const values: SchedulerTunableSnapshot[] = [];
    for (const tunable of SCHEDULER_TUNABLES) {
      try {
        const safe = assertSafeSystemPath(tunable.path, { forWrite: false });
        const raw = (await fs.readFile(safe, 'utf8')).trim();
        const current = Number.parseInt(raw, 10);
        values.push({
          ...tunable,
          current: Number.isFinite(current) ? current : raw,
        });
      } catch {
        values.push({ ...tunable, current: null, unavailable: true });
      }
    }
    return values;
  }

  async applySchedulerTunable(key: unknown, value: unknown) {
    const tunable = SCHEDULER_TUNABLES.find(t => t.key === key);
    if (!tunable) return { success: false, error: 'Unknown scheduler tunable' };
    const valid = validateSchedulerValue(tunable, value);
    if (valid == null) return { success: false, error: 'Value out of range' };
    try {
      const safe = assertSafeSystemPath(tunable.path, { forWrite: true });
      await fs.writeFile(safe, `${valid}\n`, 'utf8');
      return { success: true, key, value: valid };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }

  async runKconfigTuneStep(label: unknown = 'kconfig-tune') {
    const history = loadTuneHistory();
    const plan = planKconfigTuneIteration(history.runs);
    const candidate = plan.next;
    if (!candidate) throw new Error('No Kconfig tuning candidates are configured');
    const safeLabel = typeof label === 'string' && label.trim().length > 0
      ? label.trim().slice(0, 80)
      : 'kconfig-tune';
    const rawBenchmark: unknown = await benchmarkService.runQuickSuite(safeLabel);
    const benchmark = normalizeBenchmark(rawBenchmark);
    const run: KconfigTuneRun = {
      timestamp: Date.now(),
      candidateKey: candidate.key,
      category: candidate.category,
      score: benchmarkScore(benchmark),
      benchmark,
    };
    history.runs = [...history.runs, run].slice(-100);
    await saveTuneHistory(history);
    return { plan, run, history: history.runs.slice(-10), candidates: KCONFIG_TUNE_CANDIDATES };
  }

  async getKernelTuningSnapshot() {
    const timestamp = Date.now();
    const [config, schedulers, tuneHistory] = await Promise.all([
      this.readKernelConfig(),
      this.readSchedulerTunables(),
      Promise.resolve(loadTuneHistory()),
    ]);
    const currentPreempt = detectPreemptionModel(config.options);
    const recommended = recommendPreemption({ workload: 'desktop', current: currentPreempt });
    const preemptDiff = generateKernelConfigDiff('full', config.options);
    const audioDiff = generateKernelConfigDiff('rt', config.options);
    const tunePlan = planKconfigTuneIteration(tuneHistory.runs);
    return {
      timestamp,
      config: {
        available: config.available,
        preemption: currentPreempt,
        recommended,
        preemptDiff,
        audioDiff,
        hz: config.options.CONFIG_HZ_1000 === 'y' ? 1000 : config.options.CONFIG_HZ_250 === 'y' ? 250 : null,
      },
      compilerFlags: COMPILER_FLAG_GUIDE,
      schedulers,
      kconfigTune: {
        plan: tunePlan,
        history: tuneHistory.runs.slice(-8),
        candidates: KCONFIG_TUNE_CANDIDATES,
        note: 'Research-inspired simplified tuner — benchmarks guide which Kconfig candidate to try next in custom kernel builds.',
      },
    };
  }
}

export default new KernelTuningService();
