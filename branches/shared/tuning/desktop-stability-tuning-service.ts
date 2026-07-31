// Apply watchdog/panic sysctls, scheduler presets, nice/ionice/cpulimit, systemd watchdog drop-in.
import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import kernelTuning from '../monitoring/kernel-tuning-service.js';
import {
  WATCHDOG_SYSCTLS,
  PANIC_SYSCTLS,
  SCHEDULER_PRESETS,
} from '../monitoring/desktop-stability-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { SchedulerPresetId } from '../monitoring/desktop-stability-intelligence.js';


const ALLOWED_WATCHDOG = new Set(WATCHDOG_SYSCTLS.map(r => r.key));
const ALLOWED_PANIC = new Set(PANIC_SYSCTLS.map(r => r.key));

import {
  safeProcessPid, safeNumber, isSchedulerPresetId, kernelSysctlError, validateKernelSysctl, writeSystemdWatchdog,
} from './desktop-stability-helpers.js';

export class DesktopStabilityTuningService {
  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyKernelSysctl(
    key: unknown,
    value: unknown,
    allowlist: ReadonlySet<string>,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const validated = validateKernelSysctl(key, value, allowlist);
    if (!validated.ok) {
      return { success: false, error: 'error' in validated ? validated.error : 'Invalid sysctl' };
    }
    try {
      await fs.writeFile(validated.path, `${validated.n}\n`, 'utf8');
      return { success: true, key: validated.key, value: validated.n };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const write = await writePrivilegedFile(authSession, validated.path, `${validated.n}\n`);
      return write.success === false
        ? write
        : { success: true, key: validated.key, value: validated.n };
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  applyWatchdogSysctl(key: unknown, value: unknown, authSession: PrivilegedCommandRunner | null = null) {
    return this.applyKernelSysctl(key, value, ALLOWED_WATCHDOG, authSession);
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  applyPanicSysctl(key: unknown, value: unknown, authSession: PrivilegedCommandRunner | null = null) {
    return this.applyKernelSysctl(key, value, ALLOWED_PANIC, authSession);
  }

  async applySchedulerPreset(presetId: unknown) {
    const id: SchedulerPresetId | null = isSchedulerPresetId(presetId) ? presetId : null;
    const preset = id ? SCHEDULER_PRESETS[id] : null;
    if (!preset) return { success: false, error: 'Unknown scheduler preset' };
    const results = [];
    for (const [key, value] of Object.entries(preset.values)) {
      const result = await kernelTuning.applySchedulerTunable(key, value);
      results.push({ key, ...result });
    }
    const failed = results.filter(r => !r.success);
    return {
      success: failed.length === 0,
      preset: id,
      results,
      error: failed[0]?.error,
    };
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyProcessNice(pid: unknown, nice: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const p = safeProcessPid(pid);
    const n = safeNumber(nice, { integer: true });
    if (p == null) return { success: false, error: 'Invalid pid' };
    if (n == null || n < -20 || n > 19) return { success: false, error: 'Invalid nice (-20..19)' };
    try {
      await execFileAsync('renice', [String(n), '-p', String(p)], { timeout: 5000 });
      return { success: true, pid: p, nice: n };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('renice', [String(n), '-p', String(p)]);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyProcessIonice(
    pid: unknown,
    ioClass: unknown,
    level: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const p = safeProcessPid(pid);
    const cls = safeNumber(ioClass, { integer: true });
    const lvl = safeNumber(level, { integer: true });
    let error: string | null = null;
    if (p == null) error = 'Invalid pid';
    else if (cls == null || ![1, 2, 3].includes(cls)) {
      error = 'I/O class must be 1=real-time, 2=best-effort, 3=idle';
    } else if (lvl == null || lvl < 0 || lvl > 7) error = 'Level must be 0-7';
    if (error || p == null || cls == null || lvl == null) {
      return { success: false, error: error ?? 'Invalid ionice parameters' };
    }
    const args = ['-c', String(cls), '-n', String(lvl), '-p', String(p)];
    try {
      await execFileAsync('ionice', args, { timeout: 5000 });
      return { success: true, pid: p, ioClass: cls, level: lvl };
    } catch (err) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(err) };
      return authSession.runPrivileged('ionice', args);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyCpulimit(pid: unknown, percent: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const p = safeProcessPid(pid);
    const lim = safeNumber(percent);
    if (p == null) return { success: false, error: 'Invalid pid' };
    if (lim == null || lim < 1 || lim > 100) return { success: false, error: 'Limit must be 1-100%' };
    const args = ['-p', String(p), '-l', String(lim), '-b'];
    try {
      await execFileAsync('cpulimit', args, { timeout: 5000 });
      return { success: true, pid: p, limit: lim, note: 'cpulimit runs in background (-b).' };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('cpulimit', args);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async setSystemdWatchdog(
    runtimeSec: unknown,
    rebootSec: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    // Local validation even for trusted callers: these values land verbatim in
    // a root-owned systemd drop-in, so reject anything but plain durations.
    const durationOk = (value: unknown): value is string =>
      typeof value === 'string' && value.length <= 16 && /^(\d+s|\d+min|0|infinity)$/i.test(value);
    if (!durationOk(runtimeSec) || !durationOk(rebootSec)) {
      return { success: false, error: 'Invalid watchdog duration (expected e.g. "30s", "10min", "0", "infinity")' };
    }
    return writeSystemdWatchdog(runtimeSec, rebootSec, authSession);
  }
}

export default new DesktopStabilityTuningService();
