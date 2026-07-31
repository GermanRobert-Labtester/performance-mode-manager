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

export const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
export const PSI_HISTORY_PATH = path.join(CONFIG_DIR, 'psi-history.json');
export const PSI_BASELINE_PATH = path.join(CONFIG_DIR, 'psi-baseline.json');
export const PSI_TRIGGERS_PATH = path.join(CONFIG_DIR, 'psi-triggers.json');
export const PSI_SNAPSHOTS_PATH = path.join(CONFIG_DIR, 'psi-snapshots.json');
export const MAX_HISTORY = 17_280;
export const MAX_SNAPSHOTS = 50;
const CGROUP_WALK_MAX = 120;
// The trigger service appends a sample every second; rewriting the multi-MB
// history file that often would burn CPU and SSD for no benefit. Samples are
// kept in memory and flushed on this interval instead.
export const HISTORY_FLUSH_INTERVAL_MS = 60_000;

interface MonitorProcess {
  readonly pid: number;
  readonly name: string;
  readonly memory: number;
  readonly cpu: number;
}

interface MonitorContract {
  getProcesses(): Promise<unknown>;
  getSystemStats(): Promise<unknown>;
}

export interface PsiHistorySample {
  readonly at: number;
  readonly system: SystemPsiSummary;
}

export interface PsiProcessSnapshot {
  readonly capturedAt: number;
  readonly stats: unknown;
  readonly topMemory: readonly MonitorProcess[];
  readonly topCpu: readonly MonitorProcess[];
}

export interface StoredPsiSnapshot extends PsiProcessSnapshot {
  readonly triggerId: string | null;
}

interface SlicePressureRow extends CgroupPressureRow {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly memory: ResourcePsiSummary['some'] extends never ? never : ReturnType<typeof parsePressureFile> | null;
  readonly cpu: ReturnType<typeof parsePressureFile> | null;
  readonly io: ReturnType<typeof parsePressureFile> | null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function normalizeSystemSummary(value: unknown): SystemPsiSummary | null {
  if (!isRecord(value) || !Object.hasOwn(value, 'cpu') || !Object.hasOwn(value, 'memory') || !Object.hasOwn(value, 'io')) {
    return null;
  }
  return buildSystemPsiSummary(value.cpu, value.memory, value.io);
}

export function normalizeHistorySample(value: unknown): PsiHistorySample | null {
  if (!isRecord(value)) return null;
  const at = finiteNumber(value.at);
  const system = normalizeSystemSummary(value.system);
  return at != null && at >= 0 && system ? { at, system } : null;
}

export function normalizeMonitorProcess(value: unknown): MonitorProcess | null {
  if (!isRecord(value)) return null;
  const pid = finiteNumber(value.pid);
  if (pid == null || pid <= 0) return null;
  return {
    pid: Math.floor(pid),
    name: typeof value.name === 'string' && value.name.trim() !== '' ? value.name : `pid-${Math.floor(pid)}`,
    memory: Math.max(0, finiteNumber(value.memory) ?? 0),
    cpu: Math.max(0, finiteNumber(value.cpu) ?? 0),
  };
}

export function normalizeProcessRows(value: unknown): MonitorProcess[] {
  return Array.isArray(value)
    ? value.map(normalizeMonitorProcess).filter((row): row is MonitorProcess => row !== null)
    : [];
}

export function normalizeProcessSnapshot(value: unknown): PsiProcessSnapshot | null {
  if (!isRecord(value)) return null;
  const capturedAt = finiteNumber(value.capturedAt);
  if (capturedAt == null || capturedAt < 0) return null;
  return {
    capturedAt,
    stats: value.stats ?? null,
    topMemory: normalizeProcessRows(value.topMemory).slice(0, 10),
    topCpu: normalizeProcessRows(value.topCpu).slice(0, 10),
  };
}

export function normalizeStoredSnapshot(value: unknown): StoredPsiSnapshot | null {
  const snapshot = normalizeProcessSnapshot(value);
  if (!snapshot || !isRecord(value)) return null;
  return {
    ...snapshot,
    triggerId: typeof value.triggerId === 'string' && value.triggerId.trim() !== '' ? value.triggerId : null,
  };
}

export async function readPressureAt(filePath: string): Promise<ReturnType<typeof parsePressureFile> | null> {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    const text = await fs.readFile(safe, 'utf8');
    return parsePressureFile(text);
  } catch {
    return null;
  }
}

export async function readCgroupPressureFiles(cgroupDir: string, name: string): Promise<CgroupPressureRow | null> {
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

export async function walkCgroups(dir: string, name: string, acc: CgroupPressureRow[], depth: number = 0): Promise<void> {
  if (acc.length >= CGROUP_WALK_MAX || depth > 6) return;
  const row = await readCgroupPressureFiles(dir, name);
  if (row?.peakAvg10 != null) acc.push(row);
  let children: string[] = [];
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

export class PsiOpsCore {
  protected historyCache: PsiHistorySample[] | null;
  protected lastHistoryFlush: number;
  protected triggersCache: PsiTrigger[] | null;
  protected readonly monitor: MonitorContract;

  constructor({ monitorService = monitor }: { readonly monitorService?: MonitorContract } = {}) {
    this.historyCache = null;
    this.lastHistoryFlush = 0;
    this.triggersCache = null;
    this.monitor = monitorService;
  }
  async readSystemPressure(): Promise<SystemPsiSummary> {
    const [cpu, memory, io] = await Promise.all([
      readPressureAt('/proc/pressure/cpu'),
      readPressureAt('/proc/pressure/memory'),
      readPressureAt('/proc/pressure/io'),
    ]);
    return buildSystemPsiSummary(cpu, memory, io);
  }
  async readSlicePressure(): Promise<Array<CgroupPressureRow & { readonly level: ReturnType<typeof classifyPsiStall> }>> {
    const rows: SlicePressureRow[] = [];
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
        name: slice.label,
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
  async readFlatpakPressure(): Promise<Array<CgroupPressureRow & { readonly appId: string | null; readonly level: ReturnType<typeof classifyPsiStall> }>> {
    const userSlice = '/sys/fs/cgroup/user.slice';
    const acc: CgroupPressureRow[] = [];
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
  async readTopCgroupPressure(): Promise<Array<CgroupPressureRow & { readonly level: ReturnType<typeof classifyPsiStall> }>> {
    const roots = ['/sys/fs/cgroup/system.slice', '/sys/fs/cgroup/user.slice'];
    const acc: CgroupPressureRow[] = [];
    for (const root of roots) {
      await walkCgroups(root, path.basename(root), acc);
    }
    return rankCgroupsByPressure(acc, 24);
  }
  loadHistory(): PsiHistorySample[] {
    if (this.historyCache) return this.historyCache;
    const data = readJsonFileSync(readFileSync, PSI_HISTORY_PATH, { samples: [] }, { label: 'psi-history' });
    const samples = isRecord(data) && Array.isArray(data.samples) ? data.samples : [];
    this.historyCache = samples
      .map(normalizeHistorySample)
      .filter((sample): sample is PsiHistorySample => sample !== null)
      .slice(-MAX_HISTORY);
    return this.historyCache;
  }
  loadBaseline(): PsiBaseline | null {
    return normalizePsiBaseline(readJsonFileSync(readFileSync, PSI_BASELINE_PATH, null, { label: 'psi-baseline' }));
  }
  loadTriggers(): PsiTrigger[] {
    if (this.triggersCache) return this.triggersCache;
    const data = readJsonFileSync(readFileSync, PSI_TRIGGERS_PATH, null, { label: 'psi-triggers' });
    const values = isRecord(data) && Array.isArray(data.triggers) ? data.triggers : [];
    const triggers = values
      .map(normalizePsiTrigger)
      .filter((trigger): trigger is PsiTrigger => trigger !== null)
      .slice(0, 64);
    this.triggersCache = triggers.length > 0 ? triggers : [...DEFAULT_PSI_TRIGGERS];
    return this.triggersCache;
  }
}
