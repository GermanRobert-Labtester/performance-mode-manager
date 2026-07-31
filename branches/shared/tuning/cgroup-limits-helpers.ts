// Cgroup free functions and impls (complexity split).
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';
import { isJsonObject, readJsonFileSync } from '../safe-json.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { readFileSync, existsSync } from 'fs';
import { rmdirBestEffort } from '../fs-best-effort.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const LIMITS_FILE = path.join(CONFIG_DIR, 'cgroup-limits.json');

export interface PersistedCgroupLimit {
  readonly pid: number;
  readonly cpuCores: number | null;
  readonly memoryMb: number | null;
  readonly updatedAt: number;
}

function currentUid(): number {
  return process.getuid?.() ?? os.userInfo().uid;
}

function userCgroupBase(uid = currentUid()): string {
  return `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service`;
}

export function normalizeCgroupPid(pid: unknown): number | null {
  const safePid = typeof pid === 'number'
    ? pid
    : (typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : Number.NaN);
  if (!Number.isSafeInteger(safePid) || safePid <= 1) return null;
  return safePid;
}

export function limitCgroupPath(pid: unknown, uid = currentUid()): string | null {
  const safePid = normalizeCgroupPid(pid);
  if (safePid == null) return null;
  return `${userCgroupBase(uid)}/pmm-limit-${safePid}`;
}

export function assertUserCgroupPath(filePath: unknown): string {
  const uid = currentUid();
  const base = `${userCgroupBase(uid)}/`;
  const resolved = assertSafeSystemPath(filePath, { forWrite: true });
  if (!resolved.startsWith(base)) {
    throw new Error('Refusing cgroup path outside user delegation slice');
  }
  return resolved;
}

export function loadPersistedLimits(): PersistedCgroupLimit[] {
  const stored = readJsonFileSync(readFileSync, LIMITS_FILE, { limits: [] }, { label: 'cgroup-limits' });
  const rows = isJsonObject(stored) ? stored.limits : [];
  return parsePersistedCgroupLimits(rows);
}

export function parsePersistedCgroupLimits(value: unknown): PersistedCgroupLimit[] {
  const rows = Array.isArray(value) ? value : [];
  return rows.flatMap(value => {
    if (!isJsonObject(value)) return [];
    const pid = normalizeCgroupPid(value.pid);
    if (pid === null) return [];
    const cpuCores = typeof value.cpuCores === 'number' && Number.isFinite(value.cpuCores) ? value.cpuCores : null;
    const memoryMb = typeof value.memoryMb === 'number' && Number.isFinite(value.memoryMb) ? value.memoryMb : null;
    const updatedAt = typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : 0;
    return [{ pid, cpuCores, memoryMb, updatedAt }];
  });
}

export async function savePersistedLimits(limits: readonly PersistedCgroupLimit[]): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(LIMITS_FILE, JSON.stringify({ limits }, null, 2));
}

// A PID is live if its /proc entry still exists. Pure `/proc` probe — no signals,
// no ownership requirement — so it works for processes we don't own.
export function isPidAlive(pid: unknown): boolean {
  return typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 1 && existsSync(`/proc/${pid}`);
}

// Split persisted limits into the ones whose PID is still alive and the stale
// ones whose process has exited. Pure and injectable so it can be unit-tested
// without touching the real cgroup tree.
export function selectStaleLimits<T>(
  limits: readonly T[],
  isAlive?: (pid: number) => boolean,
): { kept: Array<T & { pid: number }>; stale: T[] };
export function selectStaleLimits(
  limits: null | undefined,
  isAlive?: (pid: number) => boolean,
): { kept: never[]; stale: never[] };
export function selectStaleLimits(
  limits: unknown,
  isAlive: (pid: number) => boolean = isPidAlive,
) {
  const kept: Array<Record<string, unknown> & { pid: number }> = [];
  const stale: unknown[] = [];
  for (const entry of Array.isArray(limits) ? limits : []) {
    if (isJsonObject(entry)
      && typeof entry.pid === 'number'
      && Number.isSafeInteger(entry.pid)
      && isAlive(entry.pid)) {
      kept.push({ ...entry, pid: entry.pid });
    } else {
      stale.push(entry);
    }
  }
  return { kept, stale };
}

export async function evacuateCgroupResidents(cgroupPath: string, errors: unknown[]): Promise<void> {
  const parentProcs = `${userCgroupBase()}/cgroup.procs`;
  const residents = await fs.readFile(`${cgroupPath}/cgroup.procs`, 'utf8').catch(() => '');
  for (const line of residents.split('\n').map(l => l.trim()).filter(Boolean)) {
    await fs.writeFile(parentProcs, `${line}\n`, 'utf8').catch(e => errors.push(e));
  }
}

export async function removeProcessLimitsImpl(pid: unknown) {
  const numericPid = normalizeCgroupPid(pid);
  const cgroupPath = limitCgroupPath(numericPid);
  if (!cgroupPath) return { success: false, error: 'Invalid PID' };
  const errors: unknown[] = [];
  try {
    assertUserCgroupPath(cgroupPath);
    await evacuateCgroupResidents(cgroupPath, errors);
    // ENOENT/ENOTEMPTY are expected (process already exited / still busy).
    await rmdirBestEffort(cgroupPath);
  } catch (error) {
    errors.push(error);
  }
  const remaining = loadPersistedLimits().filter(entry => entry.pid !== numericPid);
  await savePersistedLimits(remaining);
  return errors.length === 0
    ? { success: true, pid: numericPid }
    : { success: false, pid: numericPid, error: sanitizeErrorMessage(errors[0]) };
}

export async function reclaimDeadLimitsImpl() {
  const { kept, stale } = selectStaleLimits(loadPersistedLimits());
  for (const entry of stale) {
    const cgroupPath = limitCgroupPath(entry.pid);
    if (!cgroupPath) continue;
    try {
      assertUserCgroupPath(cgroupPath);
      await rmdirBestEffort(cgroupPath);
    } catch {
      // path outside the delegation slice — skip
    }
  }
  if (stale.length > 0) await savePersistedLimits(kept);
  return { reclaimed: stale.length, remaining: kept.length };
}

export async function readProcessLimitsImpl(pid: unknown) {
  const cgroupPath = limitCgroupPath(pid);
  if (!cgroupPath) return null;
  try {
    assertSafeSystemPath(`${cgroupPath}/cpu.max`, { forWrite: false });
    const [cpuMax, memoryMax] = await Promise.all([
      fs.readFile(`${cgroupPath}/cpu.max`, 'utf8').catch(() => 'max'),
      fs.readFile(`${cgroupPath}/memory.max`, 'utf8').catch(() => 'max'),
    ]);
    return { cgroupPath, cpuMax: cpuMax.trim(), memoryMax: memoryMax.trim() };
  } catch {
    return null;
  }
}

