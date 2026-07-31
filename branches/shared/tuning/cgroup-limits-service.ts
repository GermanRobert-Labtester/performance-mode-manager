// cgroup v2 user-delegated resource limits for individual processes.
import fs from 'fs/promises';
import { isJsonObject } from '../safe-json.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  normalizeCgroupPid,
  limitCgroupPath,
  assertUserCgroupPath,
  loadPersistedLimits,
  savePersistedLimits,
  removeProcessLimitsImpl,
  reclaimDeadLimitsImpl,
  readProcessLimitsImpl,
} from './cgroup-limits-helpers.js';

export type { PersistedCgroupLimit } from './cgroup-limits-helpers.js';
export {
  normalizeCgroupPid,
  limitCgroupPath,
  loadPersistedLimits,
  parsePersistedCgroupLimits,
  savePersistedLimits,
  isPidAlive,
  selectStaleLimits,
} from './cgroup-limits-helpers.js';

export class CgroupLimitsService {
  validateLimits(value: unknown):
    | { readonly ok: false; readonly error: string }
    | { readonly ok: true; readonly cpuCores: number | null; readonly memoryMb: number | null } {
    const row = isJsonObject(value) ? value : {};
    const { cpuCores, memoryMb } = row;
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

  async applyProcessLimits(pid: unknown, limits: unknown) {
    const validation = this.validateLimits(limits);
    if (validation.ok !== true) return { success: false, error: validation.error };
    const numericPid = normalizeCgroupPid(pid);
    const cgroupPath = limitCgroupPath(numericPid);
    if (numericPid === null || !cgroupPath) return { success: false, error: 'Invalid PID' };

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
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }

  // Tear down a single process's limit cgroup and drop it from persistence.
  // A cgroup can only be rmdir'd once empty, so move any residents back to the
  // delegation root first. Best-effort: the JSON is always pruned even if the
  // process already exited and the kernel auto-removed the (empty) cgroup.
  async removeProcessLimits(pid: unknown) {
    return removeProcessLimitsImpl(pid);
  }

  // Reclaim limit cgroups whose process has exited and prune them from the
  // persisted list, so `pmm-limit-*` cgroups and cgroup-limits.json do not grow
  // without bound. Intended to run at startup and after applying a new limit.
  async reclaimDeadLimits() {
    return reclaimDeadLimitsImpl();
  }

  async readProcessLimits(pid: unknown) {
    return readProcessLimitsImpl(pid);
  }
}

export default new CgroupLimitsService();
