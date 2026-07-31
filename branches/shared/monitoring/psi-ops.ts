// Split ops continuation.
import {
  PsiOpsCore,
  isRecord,
  normalizeProcessRows,
  normalizeStoredSnapshot,
  CONFIG_DIR,
  PSI_HISTORY_PATH,
  PSI_BASELINE_PATH,
  PSI_TRIGGERS_PATH,
  PSI_SNAPSHOTS_PATH,
  MAX_HISTORY,
  MAX_SNAPSHOTS,
  HISTORY_FLUSH_INTERVAL_MS,
  type PsiHistorySample,
  type PsiProcessSnapshot,
  type StoredPsiSnapshot,
} from './psi-ops-core.js';

export type { PsiProcessSnapshot, PsiHistorySample, StoredPsiSnapshot } from './psi-ops-core.js';
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import monitor from './monitor-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { readFileSync } from 'fs';
import { safeJsonStringify, readJsonFileSync } from '../safe-json.js';
import {
  parsePressureFile,
  buildSystemPsiSummary,
  SLICE_CGROUP_PATHS,
  isFlatpakCgroupPath,
  flatpakAppIdFromPath,
  rankCgroupsByPressure,
  buildSliceSummary,
  correlateKernelEvents,
  computePsiBaseline,
  detectPsiAnomalies,
  recommendTriggerThresholds,
  classifyPsiStall,
  DEFAULT_PSI_TRIGGERS,
  normalizePsiBaseline,
  normalizePsiTrigger,
  type CgroupPressureRow,
  type KernelPsiEvent,
  type PsiAnomaly,
  type PsiBaseline,
  type PsiTrigger,
  type ResourcePsiSummary,
  type SystemPsiSummary,
} from './psi-intelligence.js';

export class PsiOps extends PsiOpsCore {
  async saveTriggers(triggers: unknown): Promise<{ readonly success: true }> {
    const normalized = Array.isArray(triggers)
      ? triggers.map(normalizePsiTrigger).filter((trigger): trigger is PsiTrigger => trigger !== null).slice(0, 64)
      : [];
    if (normalized.length === 0) throw new TypeError('At least one valid PSI trigger is required');
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(PSI_TRIGGERS_PATH, safeJsonStringify({ triggers: normalized, updatedAt: Date.now() }, '{}') ?? '{}');
    this.triggersCache = normalized;
    return { success: true };
  }
  async appendHistorySample(system: SystemPsiSummary): Promise<PsiHistorySample[]> {
    const history = this.loadHistory();
    const sample = {
      at: Date.now(),
      system,
    };
    history.push(sample);
    while (history.length > MAX_HISTORY) history.shift();
    const now = Date.now();
    if (now - this.lastHistoryFlush >= HISTORY_FLUSH_INTERVAL_MS) {
      this.lastHistoryFlush = now;
      await this.flushHistory();
    }
    return history;
  }
  async flushHistory(): Promise<void> {
    if (!this.historyCache) return;
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(
      PSI_HISTORY_PATH,
      safeJsonStringify({ samples: this.historyCache, updatedAt: Date.now() }, '{}') ?? '{}'
    );
  }
  async updateBaselineFromHistory(): Promise<PsiBaseline> {
    const history = this.loadHistory();
    const baseline = computePsiBaseline(history.map(h => ({ system: h.system })));
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(PSI_BASELINE_PATH, safeJsonStringify(baseline, '{}') ?? '{}');
    return baseline;
  }
  async captureProcessSnapshot(): Promise<PsiProcessSnapshot> {
    const [processes, stats] = await Promise.all([
      this.monitor.getProcesses(),
      this.monitor.getSystemStats(),
    ]);
    const rows = normalizeProcessRows(processes);
    const byMem = [...rows]
      .sort((a, b) => (b.memory ?? 0) - (a.memory ?? 0))
      .slice(0, 10)
      .map(p => ({ pid: p.pid, name: p.name, memory: p.memory, cpu: p.cpu }));
    const byCpu = [...rows]
      .sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0))
      .slice(0, 10)
      .map(p => ({ pid: p.pid, name: p.name, cpu: p.cpu, memory: p.memory }));
    return {
      capturedAt: Date.now(),
      stats,
      topMemory: byMem,
      topCpu: byCpu,
    };
  }
  async storeSnapshot(snapshot: PsiProcessSnapshot, triggerId: string | null = null): Promise<StoredPsiSnapshot> {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    const data = readJsonFileSync(readFileSync, PSI_SNAPSHOTS_PATH, { snapshots: [] }, { label: 'psi-snapshots' });
    const values = isRecord(data) && Array.isArray(data.snapshots) ? data.snapshots : [];
    const list = values
      .map(normalizeStoredSnapshot)
      .filter((row): row is StoredPsiSnapshot => row !== null)
      .slice(0, MAX_SNAPSHOTS - 1);
    const stored = { ...snapshot, triggerId };
    list.unshift(stored);
    while (list.length > MAX_SNAPSHOTS) list.pop();
    await fs.writeFile(PSI_SNAPSHOTS_PATH, safeJsonStringify({ snapshots: list, updatedAt: Date.now() }, '{}') ?? '{}');
    return stored;
  }
  loadSnapshots(): StoredPsiSnapshot[] {
    const data = readJsonFileSync(readFileSync, PSI_SNAPSHOTS_PATH, { snapshots: [] }, { label: 'psi-snapshots' });
    const values = isRecord(data) && Array.isArray(data.snapshots) ? data.snapshots : [];
    return values
      .map(normalizeStoredSnapshot)
      .filter((row): row is StoredPsiSnapshot => row !== null)
      .slice(0, MAX_SNAPSHOTS);
  }
  async fetchKernelJournalLines(sinceSec: number = 120): Promise<Array<{ readonly raw: string; readonly message: string }>> {
    try {
      const text = await execFileAsync('journalctl', [
        '-k', '--no-pager', '-n', '80', '--since', `${Math.min(86_400, Math.max(1, sinceSec))} sec ago`,
      ], { timeout: 15_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
      return text.stdout.split('\n').filter(Boolean).map(line => ({ raw: line, message: line }));
    } catch {
      return [];
    }
  }
  async getPsiSnapshot({ recordHistory = true }: { readonly recordHistory?: boolean } = {}): Promise<{
    readonly timestamp: number;
    readonly system: SystemPsiSummary;
    readonly slices: Awaited<ReturnType<PsiOps['readSlicePressure']>>;
    readonly flatpak: Awaited<ReturnType<PsiOps['readFlatpakPressure']>>;
    readonly cgroups: Awaited<ReturnType<PsiOps['readTopCgroupPressure']>>;
    readonly history: readonly PsiHistorySample[];
    readonly baseline: PsiBaseline | null;
    readonly anomalies: readonly PsiAnomaly[];
    readonly triggerAdvice: ReturnType<typeof recommendTriggerThresholds>;
    readonly triggers: readonly PsiTrigger[];
    readonly snapshots: readonly StoredPsiSnapshot[];
    readonly kernelCorrelation: readonly KernelPsiEvent[];
    readonly note: string;
  }> {
    const timestamp = Date.now();
    const [system, slices, flatpak, cgroups] = await Promise.all([
      this.readSystemPressure(),
      this.readSlicePressure(),
      this.readFlatpakPressure(),
      this.readTopCgroupPressure(),
    ]);

    let history = this.loadHistory();
    if (recordHistory) {
      history = await this.appendHistorySample(system);
    }

    const baseline = this.loadBaseline();
    const anomalies = baseline?.metrics?.length
      ? detectPsiAnomalies(system, baseline)
      : [];
    const triggerAdvice = baseline?.metrics?.length
      ? recommendTriggerThresholds(baseline)
      : [];

    const recentSpike = history.slice(-12).find(h => {
      const mem = h.system?.memory?.some?.avg10 ?? 0;
      return mem >= 5;
    });
    let kernelCorrelation: KernelPsiEvent[] = [];
    if (recentSpike) {
      const lines = await this.fetchKernelJournalLines(90);
      kernelCorrelation = correlateKernelEvents({
        spikeAt: recentSpike.at ?? timestamp,
        journalLines: lines,
        windowSec: 60,
      });
    }

    return {
      timestamp,
      system,
      slices,
      flatpak,
      cgroups,
      history: history.slice(-60),
      baseline,
      anomalies,
      triggerAdvice,
      triggers: this.loadTriggers(),
      snapshots: this.loadSnapshots().slice(0, 8),
      kernelCorrelation,
      note: 'PSI measures stall time — high CPU% with low PSI is busy but responsive.',
    };
  }
}
