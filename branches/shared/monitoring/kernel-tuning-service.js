// Kernel config detection, scheduler tunables, simplified KconfigTune loop.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { gunzipSync } from 'zlib';
import { assertSafeSystemPath } from '../safe-path.js';
import benchmarkService from '../reporting/benchmark-service.js';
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
} from './kernel-tuning-intelligence.js';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';

const HISTORY_FILE = path.join(os.homedir(), '.config', 'performance-mode-manager', 'kconfig-tune-history.json');

function loadTuneHistory() {
  return readJsonFileSync(readFileSync, HISTORY_FILE, { runs: [] }, { label: 'kconfig-tune-history' });
}

async function saveTuneHistory(state) {
  await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true });
  await fs.writeFile(HISTORY_FILE, JSON.stringify(state, null, 2));
}

export class KernelTuningService {
  async readKernelConfig() {
    try {
      const gz = await fs.readFile('/proc/config.gz');
      const text = gunzipSync(gz).toString('utf8');
      return { available: true, text, options: parseKernelConfigText(text) };
    } catch {
      return { available: false, text: '', options: {} };
    }
  }

  async readSchedulerTunables() {
    const values = [];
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

  async applySchedulerTunable(key, value) {
    const tunable = SCHEDULER_TUNABLES.find(t => t.key === key);
    if (!tunable) return { success: false, error: 'Unknown scheduler tunable' };
    const valid = validateSchedulerValue(tunable, value);
    if (valid == null) return { success: false, error: 'Value out of range' };
    try {
      const safe = assertSafeSystemPath(tunable.path, { forWrite: true });
      await fs.writeFile(safe, `${valid}\n`, 'utf8');
      return { success: true, key, value: valid };
    } catch (error) {
      return { success: false, error: error?.message || String(error) };
    }
  }

  async runKconfigTuneStep(label = 'kconfig-tune') {
    const history = loadTuneHistory();
    const plan = planKconfigTuneIteration(history.runs);
    const benchmark = await benchmarkService.runQuickSuite(label);
    const run = {
      timestamp: Date.now(),
      candidateKey: plan.next.key,
      category: plan.next.category,
      score: benchmark.score ?? benchmark.opsPerSec ?? null,
      benchmark,
    };
    history.runs.push(run);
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