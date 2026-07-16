// cgroup v2 user-delegated resource limits for individual processes.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync, existsSync } from 'fs';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const LIMITS_FILE = path.join(CONFIG_DIR, 'cgroup-limits.json');

function userCgroupBase(uid = process.getuid()) {
  return `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service`;
}

export function normalizeCgroupPid(pid) {
  const safePid = typeof pid === 'number'
    ? pid
    : (typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : Number.NaN);
  if (!Number.isSafeInteger(safePid) || safePid <= 1) return null;
  return safePid;
}

export function limitCgroupPath(pid, uid = process.getuid()) {
  const safePid = normalizeCgroupPid(pid);
  if (safePid == null) return null;
  return `${userCgroupBase(uid)}/pmm-limit-${safePid}`;
}

function assertUserCgroupPath(filePath) {
  const uid = process.getuid();
  const base = `${userCgroupBase(uid)}/`;
  const resolved = assertSafeSystemPath(filePath, { forWrite: true });
  if (!resolved.startsWith(base)) {
    throw new Error('Refusing cgroup path outside user delegation slice');
  }
  return resolved;
}

export function loadPersistedLimits() {
  return readJsonFileSync(readFileSync, LIMITS_FILE, { limits: [] }, { label: 'cgroup-limits' }).limits ?? [];
}

export async function savePersistedLimits(limits) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(LIMITS_FILE, JSON.stringify({ limits }, null, 2));
}

// A PID is live if its /proc entry still exists. Pure `/proc` probe — no signals,
// no ownership requirement — so it works for processes we don't own.
export function isPidAlive(pid) {
  return Number.isSafeInteger(pid) && pid > 1 && existsSync(`/proc/${pid}`);
}

// Split persisted limits into the ones whose PID is still alive and the stale
// ones whose process has exited. Pure and injectable so it can be unit-tested
// without touching the real cgroup tree.
export function selectStaleLimits(limits, isAlive = isPidAlive) {
  const kept = [];
  const stale = [];
  for (const entry of Array.isArray(limits) ? limits : []) {
    if (entry && Number.isSafeInteger(entry.pid) && isAlive(entry.pid)) kept.push(entry);
    else stale.push(entry);
  }
  return { kept, stale };
}

export class CgroupLimitsService {
  validateLimits({ cpuCores, memoryMb }) {
    const cores = cpuCores == null ? null : Number(cpuCores);
    const mem = memoryMb == null ? null : Number(memoryMb);
    if (cores != null && (!Number.isFinite(cores) || cores < 0.1 || cores > 64)) {
      return { ok: false, error: 'cpuCores must be between 0.1 and 64' };
    }
    if (mem != null && (!Number.isFinite(mem) || mem < 64 || mem > 1_048_576)) {
      return { ok: false, error: 'memoryMb must be between 64 and 1048576' };
    }
    if (cores == null && mem == null) {
      return { ok: false, error: 'At least one limit is required' };
    }
    return { ok: true, cpuCores: cores, memoryMb: mem };
  }

  async applyProcessLimits(pid, limits) {
    const validation = this.validateLimits(limits);
    if (!validation.ok) return { success: false, error: validation.error };
    const numericPid = normalizeCgroupPid(pid);
    const cgroupPath = limitCgroupPath(numericPid);
    if (!cgroupPath) return { success: false, error: 'Invalid PID' };

    try {
      assertUserCgroupPath(cgroupPath);
      await fs.mkdir(cgroupPath, { recursive: true });
      if (validation.cpuCores != null) {
        const quota = Math.round(validation.cpuCores * 100_000);
        await fs.writeFile(`${cgroupPath}/cpu.max`, `${quota} 100000`, 'utf8');
      }
      if (validation.memoryMb != null) {
        await fs.writeFile(`${cgroupPath}/memory.max`, `${Math.round(validation.memoryMb)}M`, 'utf8');
      }
      await fs.writeFile(`${cgroupPath}/cgroup.procs`, `${numericPid}\n`, 'utf8');

      const persisted = loadPersistedLimits().filter(entry => entry.pid !== numericPid);
      persisted.push({
        pid: numericPid,
        cpuCores: validation.cpuCores,
        memoryMb: validation.memoryMb,
        updatedAt: Date.now(),
      });
      await savePersistedLimits(persisted);
      return { success: true, cgroupPath };
    } catch (error) {
      return { success: false, error: error?.message || String(error) };
    }
  }

  // Tear down a single process's limit cgroup and drop it from persistence.
  // A cgroup can only be rmdir'd once empty, so move any residents back to the
  // delegation root first. Best-effort: the JSON is always pruned even if the
  // process already exited and the kernel auto-removed the (empty) cgroup.
  async removeProcessLimits(pid) {
    const numericPid = normalizeCgroupPid(pid);
    const cgroupPath = limitCgroupPath(numericPid);
    if (!cgroupPath) return { success: false, error: 'Invalid PID' };
    const errors = [];
    try {
      assertUserCgroupPath(cgroupPath);
      const parentProcs = `${userCgroupBase()}/cgroup.procs`;
      const residents = await fs.readFile(`${cgroupPath}/cgroup.procs`, 'utf8').catch(() => '');
      for (const line of residents.split('\n').map(l => l.trim()).filter(Boolean)) {
        await fs.writeFile(parentProcs, `${line}\n`, 'utf8').catch(e => errors.push(e));
      }
      await fs.rmdir(cgroupPath).catch(e => {
        if (e?.code !== 'ENOENT') errors.push(e);
      });
    } catch (error) {
      errors.push(error);
    }
    const remaining = loadPersistedLimits().filter(entry => entry.pid !== numericPid);
    await savePersistedLimits(remaining);
    return errors.length === 0
      ? { success: true, pid: numericPid }
      : { success: false, pid: numericPid, error: errors[0]?.message || String(errors[0]) };
  }

  // Reclaim limit cgroups whose process has exited and prune them from the
  // persisted list, so `pmm-limit-*` cgroups and cgroup-limits.json do not grow
  // without bound. Intended to run at startup and after applying a new limit.
  async reclaimDeadLimits() {
    const { kept, stale } = selectStaleLimits(loadPersistedLimits());
    for (const entry of stale) {
      const cgroupPath = limitCgroupPath(entry.pid);
      if (!cgroupPath) continue;
      try {
        assertUserCgroupPath(cgroupPath);
        await fs.rmdir(cgroupPath).catch(() => {});
      } catch {
        // path outside the delegation slice — skip
      }
    }
    if (stale.length > 0) await savePersistedLimits(kept);
    return { reclaimed: stale.length, remaining: kept.length };
  }

  async readProcessLimits(pid) {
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
}

export default new CgroupLimitsService();
