// cgroup v2 user-delegated resource limits for individual processes.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const LIMITS_FILE = path.join(CONFIG_DIR, 'cgroup-limits.json');

function userCgroupBase(uid = process.getuid()) {
  return `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service`;
}

function limitCgroupPath(pid, uid = process.getuid()) {
  const safePid = Number.parseInt(String(pid), 10);
  if (!Number.isSafeInteger(safePid) || safePid <= 1) return null;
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
    const cgroupPath = limitCgroupPath(pid);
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
      await fs.writeFile(`${cgroupPath}/cgroup.procs`, `${pid}\n`, 'utf8');

      const persisted = loadPersistedLimits().filter(entry => entry.pid !== pid);
      persisted.push({
        pid,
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