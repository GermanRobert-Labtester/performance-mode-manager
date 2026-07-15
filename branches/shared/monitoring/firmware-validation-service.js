// Pre/post firmware update health validation snapshots.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const execFileAsync = promisify(execFile);
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import defaultMonitor from './monitor-service.js';
import defaultDiagnosis from '../diagnosis/diagnosis-service.js';
import benchmarkService from '../reporting/benchmark-service.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const VALIDATION_FILE = path.join(CONFIG_DIR, 'firmware-validation.json');

function loadValidationState() {
  return readJsonFileSync(readFileSync, VALIDATION_FILE, { pre: null, post: null }, { label: 'firmware-validation' });
}

async function saveValidationState(state) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(VALIDATION_FILE, JSON.stringify(state, null, 2));
}

async function diskFreeGb() {
  try {
    const { stdout } = await execFileAsync('df', ['-BG', '/'], { timeout: 5000 });
    const line = stdout.trim().split('\n')[1];
    const cols = line?.split(/\s+/);
    return cols ? Number.parseInt(cols[3], 10) : null;
  } catch {
    return null;
  }
}

export class FirmwareValidationService {
  constructor({ monitor = defaultMonitor, diagnosis = defaultDiagnosis } = {}) {
    this.monitor = monitor;
    this.diagnosis = diagnosis;
  }

  async captureBaseline(label = 'pre') {
    const timestamp = Date.now();
    const [stats, extended, findings, diskFreeGbValue] = await Promise.all([
      this.monitor.getSystemStats(),
      this.monitor.getExtendedStats(),
      this.diagnosis.getFindings(),
      diskFreeGb(),
    ]);
    let benchmark = null;
    try {
      benchmark = await benchmarkService.runQuickSuite(`firmware-${label}`);
    } catch {
      benchmark = null;
    }
    const snapshot = {
      label,
      timestamp,
      stats,
      bootProfile: extended?.bootTime,
      diskFreeGb: diskFreeGbValue,
      findingsCount: findings.length,
      benchmarkScore: benchmark?.score ?? null,
      checks: {
        diskOk: diskFreeGbValue == null || diskFreeGbValue >= 5,
        findingsOk: findings.filter(f => f.severity === 'critical').length === 0,
      },
    };
    const state = loadValidationState();
    state[label === 'post' ? 'post' : 'pre'] = snapshot;
    await saveValidationState(state);
    return snapshot;
  }

  async diffPrePost() {
    const state = loadValidationState();
    const pre = state.pre;
    const post = state.post;
    if (!pre || !post) return { available: false };
    const regressions = [];
    if (pre.benchmarkScore != null && post.benchmarkScore != null) {
      const deltaPct = ((post.benchmarkScore - pre.benchmarkScore) / pre.benchmarkScore) * 100;
      if (deltaPct < -5) regressions.push({ type: 'benchmark', deltaPct });
    }
    if (post.findingsCount > pre.findingsCount + 2) {
      regressions.push({ type: 'diagnostics', delta: post.findingsCount - pre.findingsCount });
    }
    return { available: true, pre, post, regressions };
  }
}

export default new FirmwareValidationService();