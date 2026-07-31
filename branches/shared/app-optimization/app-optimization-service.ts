// Per-application optimisation profiles and launch automation.
//
// This deliberately keeps rules declarative: a profile can be reviewed,
// exported and verified without accepting an arbitrary command from either UI.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import type { PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import { isJsonObject } from '../safe-json.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  ALLOCATORS,
  normaliseRule,
  type AppOptimizationRule,
} from './normalise-rule.js';
import {
  type AppOptimizationSnapshot,
  type InstallSystemdDropInResult,
  type SaveAppOptimizationRuleResult,
} from './app-optimization-types.js';
import { collectProcessSnapshot, processInfo } from './process-scan.js';
import { installDropInForRule } from './drop-in-builder.js';

export {
  normaliseRule,
  type AllocatorName,
  type AppNumaConfig,
  type AppOptimizationRule,
  type AppTmpfsConfig,
} from './normalise-rule.js';

export type {
  AppOptimizationProcessRow,
  AppOptimizationSnapshot,
  InstallSystemdDropInResult,
  ProcessInfo,
  SaveAppOptimizationRuleResult,
} from './app-optimization-types.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const RULES_FILE = path.join(CONFIG_DIR, 'app-optimizations.json');

async function readRules(file = RULES_FILE): Promise<AppOptimizationRule[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
    return Array.isArray(parsed)
      ? parsed
        .map(rule => normaliseRule(rule, {
          existingId: isJsonObject(rule) && typeof rule.id === 'string' ? rule.id : null,
        }))
        .filter((rule): rule is AppOptimizationRule => rule != null)
      : [];
  } catch {
    return [];
  }
}

async function writeRules(rules: readonly AppOptimizationRule[], file = RULES_FILE): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(rules, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}

async function resolveAllocator(allocator: string): Promise<string | null> {
  if (allocator === 'none') return null;
  const candidates = (ALLOCATORS as Record<string, readonly string[] | null>)[allocator] ?? [];
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch { /* try next */ }
  }
  return null;
}

export class AppOptimizationService {
  rulesFile: string;
  pollMs: number;
  timer: ReturnType<typeof setInterval> | null;
  seen: Set<string>;
  private scanInFlight = false;

  constructor({ rulesFile = RULES_FILE, pollMs = 2000 }: { rulesFile?: string; pollMs?: number } = {}) {
    this.rulesFile = rulesFile;
    this.pollMs = pollMs;
    this.timer = null;
    this.seen = new Set();
    this.scanInFlight = false;
  }

  async getSnapshot(): Promise<AppOptimizationSnapshot> {
    const [rules, allocatorPaths, pids] = await Promise.all([
      readRules(this.rulesFile),
      Promise.all(Object.keys(ALLOCATORS).map(async name => [name, await resolveAllocator(name)] as const)),
      fs.readdir('/proc').catch(() => [] as string[]),
    ]);
    const { names, oomProcesses } = await collectProcessSnapshot(pids);
    return {
      timestamp: Date.now(),
      rules,
      allocatorAvailability: Object.fromEntries(allocatorPaths.map(([name, value]) => [name, value != null])),
      activeMatches: rules.filter(rule => names.has(rule.executable)).map(rule => rule.id),
      oomProcesses: oomProcesses
        .sort((a, b) => b.oomScore - a.oomScore)
        .slice(0, 100),
      watcherRunning: this.timer !== null,
      notes: [
        'Allocator preload is applied only at process launch.',
        'NUMA memory binding is emitted only for systemd units; running processes retain existing allocations.',
      ],
    };
  }

  async saveRule(input: unknown): Promise<SaveAppOptimizationRuleResult> {
    const rules = await readRules(this.rulesFile);
    const inputId = isJsonObject(input) && typeof input.id === 'string' ? input.id : null;
    const index = inputId !== null
      ? rules.findIndex(rule => rule.id === inputId)
      : -1;
    const rule = normaliseRule(input, { existingId: index >= 0 ? rules[index].id : null });
    if (!rule) return { success: false, error: 'Invalid application optimisation rule' };
    if (index >= 0) rules[index] = rule;
    else rules.push(rule);
    await writeRules(rules, this.rulesFile);
    return { success: true, rule };
  }

  async removeRule(id: unknown): Promise<{ success: boolean; error?: string }> {
    if (typeof id !== 'string' || !/^app-[a-z0-9-]{5,60}$/.test(id)) {
      return { success: false, error: 'Invalid rule id' };
    }
    const rules = await readRules(this.rulesFile);
    const remaining = rules.filter(rule => rule.id !== id);
    if (remaining.length === rules.length) return { success: false, error: 'Rule not found' };
    await writeRules(remaining, this.rulesFile);
    return { success: true };
  }

  async applyLiveRule(id: string, pid: unknown): Promise<Record<string, unknown>> {
    const n = Number(pid);
    if (!Number.isSafeInteger(n) || n <= 2 || n > 2 ** 22) {
      return { success: false, error: 'Invalid pid' };
    }
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    const proc = await processInfo(Number(pid));
    if (!rule || !proc) return { success: false, error: 'Rule or process not found' };
    if (proc.executable !== rule.executable) {
      return { success: false, error: 'Process no longer matches this rule' };
    }
    const applied: string[] = [];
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

  async mountTmpfs(id: string, authSession: PrivilegedCommandRunner | null | undefined): Promise<Record<string, unknown>> {
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    if (!rule?.tmpfs) return { success: false, error: 'This rule has no tmpfs configuration' };
    if (!authSession) return { success: false, error: 'Fresh authentication required for mounting tmpfs' };
    await fs.mkdir(rule.tmpfs.path, { recursive: true, mode: 0o700 });
    const options = [`size=${rule.tmpfs.sizeMb}M`, 'mode=0700'];
    if (rule.tmpfs.noSwap) options.push('noswap');
    const result = await authSession.runPrivileged('mount', [
      '-t', 'tmpfs', '-o', options.join(','), 'tmpfs', rule.tmpfs.path,
    ]);
    return result.success === false ? result as Record<string, unknown> : { success: true, path: rule.tmpfs.path, options };
  }

  async installSystemdDropIn(
    id: string,
    unit: string,
    authSession: PrivilegedCommandRunner,
  ): Promise<InstallSystemdDropInResult> {
    const rule = (await readRules(this.rulesFile)).find(item => item.id === id && item.enabled);
    if (!rule) return { success: false, error: 'Rule not found' };
    const allocatorPath = await resolveAllocator(rule.allocator);
    return installDropInForRule({ unit, rule, allocatorPath, authSession });
  }

  async verifyRule(id: string, pid: number): Promise<Record<string, unknown>> {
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

  async startWatcher(): Promise<{ success: boolean; alreadyRunning?: boolean }> {
    if (this.timer) return { success: true, alreadyRunning: true };
    this.seen = new Set((await fs.readdir('/proc').catch(() => [] as string[])).filter(p => /^\d+$/.test(p)));
    this.timer = setInterval(() => {
      void this.safeScanLaunches();
    }, this.pollMs);
    this.timer.unref?.();
    return { success: true };
  }

  stopWatcher(): { success: boolean } {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.scanInFlight = false;
    this.seen.clear();
    return { success: true };
  }

  private async safeScanLaunches(): Promise<void> {
    if (this.scanInFlight) return;
    this.scanInFlight = true;
    try {
      await this.scanLaunches();
    } catch (error: unknown) {
      logWarn('App optimization launch scan failed:', sanitizeErrorMessage(error));
    } finally {
      this.scanInFlight = false;
    }
  }

  async scanLaunches(): Promise<void> {
    const now = new Set((await fs.readdir('/proc').catch(() => [] as string[])).filter(p => /^\d+$/.test(p)));
    const rules = (await readRules(this.rulesFile)).filter(
      rule => rule.enabled && (rule.affinity || rule.oomScoreAdj != null),
    );
    for (const pid of now) {
      if (this.seen.has(pid)) continue;
      const proc = await processInfo(pid);
      const rule = proc && rules.find(item => item.executable === proc.executable);
      if (rule) {
        await this.applyLiveRule(rule.id, Number(pid)).catch((error: unknown) => {
          logWarn(`App optimization apply failed (rule ${rule.id}, pid ${pid}):`, sanitizeErrorMessage(error));
        });
      }
    }
    this.seen = now;
  }
}

export const appOptimization = new AppOptimizationService();
