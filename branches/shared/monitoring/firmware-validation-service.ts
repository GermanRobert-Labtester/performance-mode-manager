// Pre/post firmware update health validation snapshots.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import defaultMonitor from './monitor-service.js';
import defaultDiagnosis from '../diagnosis/diagnosis-service.js';
import benchmarkService from '../reporting/benchmark-service.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const VALIDATION_FILE = path.join(CONFIG_DIR, 'firmware-validation.json');

interface MonitorContract {
  getSystemStats(): Promise<unknown>;
  getExtendedStats(): Promise<unknown>;
}

interface DiagnosisContract {
  getFindings(): Promise<unknown>;
}

export interface FirmwareValidationSnapshot {
  readonly label: 'pre' | 'post';
  readonly timestamp: number;
  readonly stats: unknown;
  readonly bootProfile: unknown;
  readonly diskFreeGb: number | null;
  readonly findingsCount: number;
  readonly benchmarkScore: number | null;
  readonly checks: {
    readonly diskOk: boolean;
    readonly findingsOk: boolean;
  };
}

interface ValidationState {
  pre: FirmwareValidationSnapshot | null;
  post: FirmwareValidationSnapshot | null;
}

export type FirmwareValidationRegression =
  | { readonly type: 'benchmark'; readonly deltaPct: number }
  | { readonly type: 'diagnostics'; readonly delta: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeValidationSnapshot(value: unknown, expectedLabel: 'pre' | 'post'): FirmwareValidationSnapshot | null {
  if (!isRecord(value) || !isRecord(value.checks)) return null;
  const timestamp = finiteNumber(value.timestamp);
  const findingsCount = finiteNumber(value.findingsCount);
  if (timestamp == null || findingsCount == null) return null;
  return {
    label: expectedLabel,
    timestamp,
    stats: value.stats,
    bootProfile: value.bootProfile,
    diskFreeGb: finiteNumber(value.diskFreeGb),
    findingsCount: Math.max(0, Math.floor(findingsCount)),
    benchmarkScore: finiteNumber(value.benchmarkScore),
    checks: {
      diskOk: value.checks.diskOk === true,
      findingsOk: value.checks.findingsOk === true,
    },
  };
}

function loadValidationState(): ValidationState {
  const stored: unknown = readJsonFileSync(
    readFileSync,
    VALIDATION_FILE,
    { pre: null, post: null },
    { label: 'firmware-validation' },
  );
  if (!isRecord(stored)) return { pre: null, post: null };
  return {
    pre: normalizeValidationSnapshot(stored.pre, 'pre'),
    post: normalizeValidationSnapshot(stored.post, 'post'),
  };
}

async function saveValidationState(state: ValidationState): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(VALIDATION_FILE, JSON.stringify(state, null, 2));
}

async function diskFreeGb(): Promise<number | null> {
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
  private readonly monitor: MonitorContract;
  private readonly diagnosis: DiagnosisContract;

  constructor({
    monitor = defaultMonitor,
    diagnosis = defaultDiagnosis,
  }: {
    monitor?: MonitorContract;
    diagnosis?: DiagnosisContract;
  } = {}) {
    this.monitor = monitor;
    this.diagnosis = diagnosis;
  }

  async captureBaseline(label: unknown = 'pre'): Promise<FirmwareValidationSnapshot> {
    const normalizedLabel: 'pre' | 'post' = label === 'post' ? 'post' : 'pre';
    const timestamp = Date.now();
    const [stats, extended, findings, diskFreeGbValue] = await Promise.all([
      this.monitor.getSystemStats(),
      this.monitor.getExtendedStats(),
      this.diagnosis.getFindings(),
      diskFreeGb(),
    ]);
    let benchmark: unknown = null;
    try {
      benchmark = await benchmarkService.runQuickSuite(`firmware-${normalizedLabel}`);
    } catch {
      benchmark = null;
    }
    const extendedRecord = isRecord(extended) ? extended : {};
    const findingsRows = Array.isArray(findings) ? findings.filter(isRecord) : [];
    const benchmarkRecord = isRecord(benchmark) ? benchmark : {};
    const snapshot: FirmwareValidationSnapshot = {
      label: normalizedLabel,
      timestamp,
      stats,
      bootProfile: extendedRecord.bootTime,
      diskFreeGb: diskFreeGbValue,
      findingsCount: findingsRows.length,
      benchmarkScore: finiteNumber(benchmarkRecord.score),
      checks: {
        diskOk: diskFreeGbValue == null || diskFreeGbValue >= 5,
        findingsOk: findingsRows.every(finding => finding.severity !== 'critical'),
      },
    };
    const state = loadValidationState();
    state[normalizedLabel] = snapshot;
    await saveValidationState(state);
    return snapshot;
  }

  async diffPrePost() {
    const state = loadValidationState();
    return diffFirmwareValidationSnapshots(state.pre, state.post);
  }
}

export function diffFirmwareValidationSnapshots(
  pre: FirmwareValidationSnapshot | null,
  post: FirmwareValidationSnapshot | null,
) {
    if (!pre || !post) return { available: false };
    const regressions: FirmwareValidationRegression[] = [];
    if (pre.benchmarkScore != null && pre.benchmarkScore !== 0 && post.benchmarkScore != null) {
      const deltaPct = ((post.benchmarkScore - pre.benchmarkScore) / pre.benchmarkScore) * 100;
      if (deltaPct < -5) regressions.push({ type: 'benchmark', deltaPct });
    }
    if (post.findingsCount > pre.findingsCount + 2) {
      regressions.push({ type: 'diagnostics', delta: post.findingsCount - pre.findingsCount });
    }
    return { available: true, pre, post, regressions };
}

export default new FirmwareValidationService();
