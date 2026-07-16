// Per-application optimisation profiles and launch automation.
//
// This deliberately keeps rules declarative: a profile can be reviewed,
// exported and verified without accepting an arbitrary command from either UI.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { writePrivilegedFile } from '../tuning/privileged-file-write.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const RULES_FILE = path.join(CONFIG_DIR, 'app-optimizations.json');
const ALLOCATORS = Object.freeze({
  none: null,
  jemalloc: ['/usr/lib64/libjemalloc.so.2', '/usr/lib/x86_64-linux-gnu/libjemalloc.so.2', '/usr/lib/libjemalloc.so.2'],
  mimalloc: ['/usr/lib64/libmimalloc.so.2', '/usr/lib/x86_64-linux-gnu/libmimalloc.so.2', '/usr/lib/libmimalloc.so.2'],
  tcmalloc: ['/usr/lib64/libtcmalloc.so.4', '/usr/lib/x86_64-linux-gnu/libtcmalloc.so.4', '/usr/lib/libtcmalloc.so.4'],
});
const SAFE_EXECUTABLE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const SAFE_UNIT = /^[A-Za-z0-9@_.-]+\.service$/;
const SAFE_TMPFS_PREFIXES = ['/tmp/', `/run/user/${process.getuid?.() ?? 0}/`];

function isCpuList(value) {
  return typeof value === 'string' && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(value) && value.length <= 128;
}

function normaliseRule(input, { existingId = null } = {}) {
  if (!input || typeof input !== 'object') return null;
  const rawExecutable = typeof input.executable === 'string' ? input.executable.trim() : '';
  // Accept a real absolute executable path for convenience, but never turn a
  // relative/path-traversal string into a trusted basename.
  if (rawExecutable.includes('/') && (!path.posix.isAbsolute(rawExecutable) || rawExecutable.split('/').includes('..'))) return null;
  const executable = rawExecutable ? path.posix.basename(rawExecutable) : '';
  if (!SAFE_EXECUTABLE.test(executable)) return null;
  const allocator = input.allocator ?? 'none';
  if (!Object.hasOwn(ALLOCATORS, allocator)) return null;
  const affinity = input.affinity == null || input.affinity === '' ? null : String(input.affinity);
  if (affinity && !isCpuList(affinity)) return null;
  const numa = input.numa && typeof input.numa === 'object' ? {
    cpuNodes: input.numa.cpuNodes == null || input.numa.cpuNodes === '' ? null : String(input.numa.cpuNodes),
    memoryNodes: input.numa.memoryNodes == null || input.numa.memoryNodes === '' ? null : String(input.numa.memoryNodes),
  } : null;
  if (numa && ((numa.cpuNodes && !isCpuList(numa.cpuNodes)) || (numa.memoryNodes && !isCpuList(numa.memoryNodes)))) return null;
  const oomScoreAdj = input.oomScoreAdj == null || input.oomScoreAdj === '' ? null : Number(input.oomScoreAdj);
  if (oomScoreAdj != null && (!Number.isInteger(oomScoreAdj) || oomScoreAdj < -1000 || oomScoreAdj > 1000)) return null;
  let tmpfs = null;
  if (input.tmpfs && typeof input.tmpfs === 'object') {
    const mountPath = typeof input.tmpfs.path === 'string' ? path.posix.normalize(input.tmpfs.path) : '';
    const sizeMb = Number(input.tmpfs.sizeMb);
    if (!SAFE_TMPFS_PREFIXES.some(prefix => mountPath.startsWith(prefix))
      || mountPath.includes('..') || !Number.isInteger(sizeMb) || sizeMb < 16 || sizeMb > 65_536) return null;
    tmpfs = { path: mountPath, sizeMb, noSwap: input.tmpfs.noSwap === true };
  }
  return {
    id: existingId ?? (typeof input.id === 'string' && /^[a-z0-9-]{8,64}$/.test(input.id)
      ? input.id : `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`),
    executable,
    allocator,
    affinity,
    numa,
    oomScoreAdj,
    tmpfs,
    enabled: input.enabled !== false,
    updatedAt: Date.now(),
  };
}

async function readRules(file = RULES_FILE) {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return Array.isArray(parsed) ? parsed.map(rule => normaliseRule(rule, { existingId: rule.id })).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function writeRules(rules, file = RULES_FILE) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(rules, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}

async function processInfo(pid) {
  try {
    const [comm, status, maps] = await Promise.all([
      fs.readFile(`/proc/${pid}/comm`, 'utf8'),
      fs.readFile(`/proc/${pid}/status`, 'utf8'),
      fs.readFile(`/proc/${pid}/maps`, 'utf8').catch(() => ''),
    ]);
    const allowed = /^Cpus_allowed_list:\s*(.+)$/m.exec(status)?.[1]?.trim() ?? null;
    const oomScore = /^oom_score_adj:\s*(-?\d+)$/m.exec(await fs.readFile(`/proc/${pid}/oom_score_adj`, 'utf8').then(v => `oom_score_adj:${v.trim()}`).catch(() => ''))?.[1] ?? null;
    return { pid: Number(pid), executable: comm.trim(), affinity: allowed, oomScoreAdj: oomScore == null ? null : Number(oomScore), maps };
  } catch {
    return null;
  }
}

async function resolveAllocator(allocator) {
  if (allocator === 'none') return null;
  for (const candidate of ALLOCATORS[allocator] ?? []) {
    try { await fs.access(candidate); return candidate; } catch { /* try next */ }
  }
  return null;
}

export class AppOptimizationService {
  constructor({ rulesFile = RULES_FILE, pollMs = 2000 } = {}) {
    this.rulesFile = rulesFile;
    this.pollMs = pollMs;
    this.timer = null;
    this.seen = new Set();
  }

  async getSnapshot() {
    const [rules, allocatorPaths, pids] = await Promise.all([
      readRules(this.rulesFile),
      Promise.all(Object.keys(ALLOCATORS).map(async name => [name, await resolveAllocator(name)])),
      fs.readdir('/proc').catch(() => []),
    ]);
    const names = new Set(); const oomProcesses = [];
    for (const pid of pids.filter(p => /^\d+$/.test(p)).slice(0, 4096)) {
      const info = await processInfo(pid);
      if (info) {
        names.add(info.executable);
        const [score, status] = await Promise.all([fs.readFile(`/proc/${pid}/oom_score`, 'utf8').catch(() => ''), fs.readFile(`/proc/${pid}/status`, 'utf8').catch(() => '')]);
        const rssKb = Number.parseInt(/^VmRSS:\s*(\d+)/m.exec(status)?.[1], 10);
        oomProcesses.push({ pid: info.pid, executable: info.executable, oomScore: Number.parseInt(score, 10), oomScoreAdj: info.oomScoreAdj, rssKb: Number.isFinite(rssKb) ? rssKb : null });
      }
    }
    return {
      timestamp: Date.now(),
      rules,
      allocatorAvailability: Object.fromEntries(allocatorPaths.map(([name, value]) => [name, value != null])),
      activeMatches: rules.filter(rule => names.has(rule.executable)).map(rule => rule.id),
      oomProcesses: oomProcesses.filter(row => Number.isFinite(row.oomScore)).sort((a, b) => b.oomScore - a.oomScore).slice(0, 100),
      watcherRunning: this.timer !== null,
      notes: ['Allocator preload is applied only at process launch.', 'NUMA memory binding is emitted only for systemd units; running processes retain existing allocations.'],
    };
  }

  async saveRule(input) {
    const rules = await readRules(this.rulesFile);
    const index = typeof input?.id === 'string' ? rules.findIndex(rule => rule.id === input.id) : -1;
    const rule = normaliseRule(input, { existingId: index >= 0 ? rules[index].id : null });
    if (!rule) return { success: false, error: 'Invalid application optimisation rule' };
    if (index >= 0) rules[index] = rule;
    else rules.push(rule);
    await writeRules(rules, this.rulesFile);
    return { success: true, rule };
  }

  async removeRule(id) {
    if (typeof id !== 'string' || !/^app-[a-z0-9-]{5,60}$/.test(id)) return { success: false, error: 'Invalid rule id' };
    const rules = await readRules(this.rulesFile);
    const remaining = rules.filter(rule => rule.id !== id);
    if (remaining.length === rules.length) return { success: false, error: 'Rule not found' };
    await writeRules(remaining, this.rulesFile);
    return { success: true };
  }

  async applyLiveRule(id, pid) {
    if (!Number.isSafeInteger(Number(pid)) || Number(pid) < 2) return { success: false, error: 'Invalid pid' };
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    const proc = await processInfo(Number(pid));
    if (!rule || !proc) return { success: false, error: 'Rule or process not found' };
    if (proc.executable !== rule.executable) return { success: false, error: 'Process no longer matches this rule' };
    const applied = [];
    if (rule.affinity) {
      await execFileAsync('taskset', ['-pc', rule.affinity, String(proc.pid)], { timeout: 5000 });
      applied.push('affinity');
    }
    if (rule.oomScoreAdj != null) {
      await fs.writeFile(`/proc/${proc.pid}/oom_score_adj`, String(rule.oomScoreAdj));
      applied.push('oomScoreAdj');
    }
    return { success: true, pid: proc.pid, applied, verification: await this.verifyRule(id, proc.pid) };
  }

  async mountTmpfs(id, authSession) {
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    if (!rule?.tmpfs) return { success: false, error: 'This rule has no tmpfs configuration' };
    if (!authSession) return { success: false, error: 'Fresh authentication required for mounting tmpfs' };
    await fs.mkdir(rule.tmpfs.path, { recursive: true, mode: 0o700 });
    const options = [`size=${rule.tmpfs.sizeMb}M`, 'mode=0700'];
    if (rule.tmpfs.noSwap) options.push('noswap');
    const result = await authSession.runPrivileged('mount', ['-t', 'tmpfs', '-o', options.join(','), 'tmpfs', rule.tmpfs.path]);
    return result.success === false ? result : { success: true, path: rule.tmpfs.path, options };
  }

  async installSystemdDropIn(id, unit, authSession) {
    if (!SAFE_UNIT.test(unit)) return { success: false, error: 'Invalid systemd service unit' };
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    if (!rule) return { success: false, error: 'Rule not found' };
    const allocatorPath = await resolveAllocator(rule.allocator);
    if (rule.allocator !== 'none' && !allocatorPath) return { success: false, error: `${rule.allocator} is not installed` };
    const lines = ['# Managed by Performance Mode Manager — app optimisation profile', '[Service]'];
    if (allocatorPath) lines.push(`Environment="LD_PRELOAD=${allocatorPath}"`);
    if (rule.affinity) lines.push(`CPUAffinity=${rule.affinity}`);
    if (rule.oomScoreAdj != null) lines.push(`OOMScoreAdjust=${rule.oomScoreAdj}`);
    if (rule.numa?.cpuNodes || rule.numa?.memoryNodes) {
      lines.push('# NUMA binding requires a unit-specific ExecStart wrapper; see rule preview.');
    }
    const target = `/etc/systemd/system/${unit}.d/30-pmm-app-optimizer.conf`;
    const write = await writePrivilegedFile(authSession, target, `${lines.join('\n')}\n`, { mkdirParent: true });
    if (write.success === false) return write;
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    return reload.success === false ? reload : { success: true, target, content: lines.join('\n') };
  }

  async verifyRule(id, pid) {
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id);
    const proc = await processInfo(pid);
    if (!rule || !proc) return { success: false, error: 'Rule or process not found' };
    const allocatorPath = await resolveAllocator(rule.allocator);
    return {
      success: true,
      pid: proc.pid,
      checks: {
        executable: proc.executable === rule.executable,
        affinity: !rule.affinity || proc.affinity === rule.affinity,
        oomScoreAdj: rule.oomScoreAdj == null || proc.oomScoreAdj === rule.oomScoreAdj,
        allocator: rule.allocator === 'none' ? true : Boolean(allocatorPath && proc.maps.includes(allocatorPath)),
      },
    };
  }

  async startWatcher() {
    if (this.timer) return { success: true, alreadyRunning: true };
    this.seen = new Set((await fs.readdir('/proc').catch(() => [])).filter(p => /^\d+$/.test(p)));
    this.timer = setInterval(() => this.scanLaunches().catch(() => {}), this.pollMs);
    this.timer.unref?.();
    return { success: true };
  }

  stopWatcher() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.seen.clear();
    return { success: true };
  }

  async scanLaunches() {
    const now = new Set((await fs.readdir('/proc').catch(() => [])).filter(p => /^\d+$/.test(p)));
    const rules = (await readRules(this.rulesFile)).filter(rule => rule.enabled && (rule.affinity || rule.oomScoreAdj != null));
    for (const pid of now) {
      if (this.seen.has(pid)) continue;
      const proc = await processInfo(pid);
      const rule = proc && rules.find(item => item.executable === proc.executable);
      if (rule) await this.applyLiveRule(rule.id, Number(pid)).catch(() => {});
    }
    this.seen = now;
  }
}

export const appOptimization = new AppOptimizationService();
export { normaliseRule };
