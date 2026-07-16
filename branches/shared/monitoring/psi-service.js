// PSI live reads, history, cgroup/slice/Flatpak breakdown, kernel correlation.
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
} from './psi-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const PSI_HISTORY_PATH = path.join(CONFIG_DIR, 'psi-history.json');
const PSI_BASELINE_PATH = path.join(CONFIG_DIR, 'psi-baseline.json');
const PSI_TRIGGERS_PATH = path.join(CONFIG_DIR, 'psi-triggers.json');
const PSI_SNAPSHOTS_PATH = path.join(CONFIG_DIR, 'psi-snapshots.json');
const MAX_HISTORY = 17_280;
const MAX_SNAPSHOTS = 50;
const CGROUP_WALK_MAX = 120;
// The trigger service appends a sample every second; rewriting the multi-MB
// history file that often would burn CPU and SSD for no benefit. Samples are
// kept in memory and flushed on this interval instead.
const HISTORY_FLUSH_INTERVAL_MS = 60_000;

async function readPressureAt(filePath) {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    const text = await fs.readFile(safe, 'utf8');
    return parsePressureFile(text);
  } catch {
    return null;
  }
}

async function readCgroupPressureFiles(cgroupDir, name) {
  const base = assertSafeSystemPath(cgroupDir, { forWrite: false });
  if (!base) return null;
  const [cpu, memory, io] = await Promise.all([
    readPressureAt(`${base}/cpu.pressure`),
    readPressureAt(`${base}/memory.pressure`),
    readPressureAt(`${base}/io.pressure`),
  ]);
  const peak = Math.max(
    cpu?.some?.avg10 ?? 0, cpu?.full?.avg10 ?? 0,
    memory?.some?.avg10 ?? 0, memory?.full?.avg10 ?? 0,
    io?.some?.avg10 ?? 0, io?.full?.avg10 ?? 0,
  );
  return {
    path: cgroupDir,
    name,
    cpu,
    memory,
    io,
    peakAvg10: peak > 0 ? peak : null,
  };
}

async function walkCgroups(dir, name, acc, depth = 0) {
  if (acc.length >= CGROUP_WALK_MAX || depth > 6) return;
  const row = await readCgroupPressureFiles(dir, name);
  if (row?.peakAvg10 != null) acc.push(row);
  let children = [];
  try {
    const safe = assertSafeSystemPath(dir, { forWrite: false });
    children = await fs.readdir(safe);
  } catch {
    return;
  }
  for (const child of children) {
    if (child.startsWith('cgroup.') || child === 'cgroup.procs' || child === 'cgroup.events') continue;
    if (!child.includes('.slice') && !child.includes('.scope') && !child.includes('.service')) continue;
    await walkCgroups(`${dir}/${child}`, child, acc, depth + 1);
    if (acc.length >= CGROUP_WALK_MAX) break;
  }
}

export class PsiService {
  constructor() {
    this.historyCache = null;   // in-memory samples; single writer per process
    this.lastHistoryFlush = 0;
    this.triggersCache = null;  // invalidated by saveTriggers()
  }

  async readSystemPressure() {
    const [cpu, memory, io] = await Promise.all([
      readPressureAt('/proc/pressure/cpu'),
      readPressureAt('/proc/pressure/memory'),
      readPressureAt('/proc/pressure/io'),
    ]);
    return buildSystemPsiSummary(cpu, memory, io);
  }

  async readSlicePressure() {
    const rows = [];
    for (const slice of SLICE_CGROUP_PATHS) {
      const mem = await readPressureAt(`${slice.path}/memory.pressure`);
      const cpu = await readPressureAt(`${slice.path}/cpu.pressure`);
      const io = await readPressureAt(`${slice.path}/io.pressure`);
      const peak = Math.max(
        mem?.some?.avg10 ?? 0, mem?.full?.avg10 ?? 0,
        cpu?.some?.avg10 ?? 0, cpu?.full?.avg10 ?? 0,
        io?.some?.avg10 ?? 0, io?.full?.avg10 ?? 0,
      );
      rows.push({
        id: slice.id,
        label: slice.label,
        path: slice.path,
        memory: mem,
        cpu,
        io,
        peakAvg10: peak > 0 ? peak : null,
      });
    }
    return buildSliceSummary(rows);
  }

  async readFlatpakPressure() {
    const userSlice = '/sys/fs/cgroup/user.slice';
    const acc = [];
    await walkCgroups(userSlice, 'user.slice', acc);
    return acc
      .filter(c => isFlatpakCgroupPath(c.path))
      .map(c => ({
        ...c,
        appId: flatpakAppIdFromPath(c.path),
        level: c.peakAvg10 != null ? classifyPsiStall(c.peakAvg10) : 'ok',
      }))
      .sort((a, b) => (b.peakAvg10 ?? 0) - (a.peakAvg10 ?? 0))
      .slice(0, 24);
  }

  async readTopCgroupPressure() {
    const roots = ['/sys/fs/cgroup/system.slice', '/sys/fs/cgroup/user.slice'];
    const acc = [];
    for (const root of roots) {
      await walkCgroups(root, path.basename(root), acc);
    }
    return rankCgroupsByPressure(acc, 24);
  }

  loadHistory() {
    if (this.historyCache) return this.historyCache;
    const data = readJsonFileSync(readFileSync, PSI_HISTORY_PATH, { samples: [] }, { label: 'psi-history' });
    this.historyCache = Array.isArray(data.samples) ? data.samples : [];
    return this.historyCache;
  }

  loadBaseline() {
    return readJsonFileSync(readFileSync, PSI_BASELINE_PATH, null, { label: 'psi-baseline' });
  }

  loadTriggers() {
    if (this.triggersCache) return this.triggersCache;
    const data = readJsonFileSync(readFileSync, PSI_TRIGGERS_PATH, null, { label: 'psi-triggers' });
    this.triggersCache = data?.triggers?.length ? data.triggers : [...DEFAULT_PSI_TRIGGERS];
    return this.triggersCache;
  }

  async saveTriggers(triggers) {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(PSI_TRIGGERS_PATH, safeJsonStringify({ triggers, updatedAt: Date.now() }, '{}'));
    this.triggersCache = Array.isArray(triggers) && triggers.length ? triggers : null;
    return { success: true };
  }

  async appendHistorySample(system) {
    const history = this.loadHistory();
    const sample = {
      at: Date.now(),
      system: {
        cpu: system.cpu,
        memory: system.memory,
        io: system.io,
      },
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

  async flushHistory() {
    if (!this.historyCache) return;
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(
      PSI_HISTORY_PATH,
      safeJsonStringify({ samples: this.historyCache, updatedAt: Date.now() }, '{}')
    );
  }

  async updateBaselineFromHistory() {
    const history = this.loadHistory();
    const baseline = computePsiBaseline(history.map(h => ({ system: h.system })));
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(PSI_BASELINE_PATH, safeJsonStringify(baseline, '{}'));
    return baseline;
  }

  async captureProcessSnapshot() {
    const [processes, stats] = await Promise.all([
      monitor.getProcesses(),
      monitor.getSystemStats(),
    ]);
    const byMem = [...(processes ?? [])]
      .sort((a, b) => (b.memory ?? 0) - (a.memory ?? 0))
      .slice(0, 10)
      .map(p => ({ pid: p.pid, name: p.name, memory: p.memory, cpu: p.cpu }));
    const byCpu = [...(processes ?? [])]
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

  async storeSnapshot(snapshot, triggerId = null) {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    const data = readJsonFileSync(readFileSync, PSI_SNAPSHOTS_PATH, { snapshots: [] }, { label: 'psi-snapshots' });
    const list = Array.isArray(data.snapshots) ? data.snapshots : [];
    list.unshift({ ...snapshot, triggerId });
    while (list.length > MAX_SNAPSHOTS) list.pop();
    await fs.writeFile(PSI_SNAPSHOTS_PATH, safeJsonStringify({ snapshots: list, updatedAt: Date.now() }, '{}'));
    return list[0];
  }

  loadSnapshots() {
    const data = readJsonFileSync(readFileSync, PSI_SNAPSHOTS_PATH, { snapshots: [] }, { label: 'psi-snapshots' });
    return Array.isArray(data.snapshots) ? data.snapshots : [];
  }

  async fetchKernelJournalLines(sinceSec = 120) {
    try {
      const text = await execFileAsync('journalctl', [
        '-k', '--no-pager', '-n', '80', '--since', `${sinceSec} sec ago`,
      ], { timeout: 15_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
      return text.stdout.split('\n').filter(Boolean).map(line => ({ raw: line, message: line }));
    } catch {
      return [];
    }
  }

  async getPsiSnapshot({ recordHistory = true } = {}) {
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
    let kernelCorrelation = [];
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

export default new PsiService();