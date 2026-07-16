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


const ALLOWED_WATCHDOG = new Set(WATCHDOG_SYSCTLS.map(r => r.key));
const ALLOWED_PANIC = new Set(PANIC_SYSCTLS.map(r => r.key));

function safeProcessPid(pid) {
  const value = typeof pid === 'number'
    ? pid
    : (typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : Number.NaN);
  return Number.isSafeInteger(value) && value > 1 ? value : null;
}

function safeNumber(value, { integer = false } = {}) {
  const numeric = typeof value === 'number'
    ? value
    : (typeof value === 'string' && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)
      ? Number(value)
      : Number.NaN);
  return Number.isFinite(numeric) && (!integer || Number.isInteger(numeric)) ? numeric : null;
}

export class DesktopStabilityTuningService {
  async applyKernelSysctl(key, value, allowlist, authSession = null) {
    const row = [...WATCHDOG_SYSCTLS, ...PANIC_SYSCTLS].find(r => r.key === key);
    if (!row || !allowlist.has(key)) return { success: false, error: 'Unknown or disallowed sysctl' };
    const n = Number(value);
    if (!Number.isFinite(n)) return { success: false, error: 'Invalid value' };
    if (row.type === 'bool' && n !== 0 && n !== 1) return { success: false, error: 'Bool sysctl must be 0 or 1' };
    let safe;
    try {
      safe = assertSafeSystemPath(row.path, { forWrite: true });
    } catch (error) {
      return { success: false, error: error?.message || String(error) };
    }
    try {
      await fs.writeFile(safe, `${n}\n`, 'utf8');
      return { success: true, key, value: n };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, safe, `${n}\n`);
      return write.success === false
        ? write
        : { success: true, key, value: n };
    }
  }

  applyWatchdogSysctl(key, value, authSession = null) {
    return this.applyKernelSysctl(key, value, ALLOWED_WATCHDOG, authSession);
  }

  applyPanicSysctl(key, value, authSession = null) {
    return this.applyKernelSysctl(key, value, ALLOWED_PANIC, authSession);
  }

  async applySchedulerPreset(presetId) {
    const preset = SCHEDULER_PRESETS[presetId];
    if (!preset) return { success: false, error: 'Unknown scheduler preset' };
    const results = [];
    for (const [key, value] of Object.entries(preset.values)) {
      const result = await kernelTuning.applySchedulerTunable(key, value);
      results.push({ key, ...result });
    }
    const failed = results.filter(r => !r.success);
    return {
      success: failed.length === 0,
      preset: presetId,
      results,
      error: failed[0]?.error,
    };
  }

  async applyProcessNice(pid, nice, authSession = null) {
    const p = safeProcessPid(pid);
    const n = safeNumber(nice, { integer: true });
    if (p == null) return { success: false, error: 'Invalid pid' };
    if (n == null || n < -20 || n > 19) return { success: false, error: 'Invalid nice (-20..19)' };
    try {
      await execFileAsync('renice', [String(n), '-p', String(p)], { timeout: 5000 });
      return { success: true, pid: p, nice: n };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('renice', [String(n), '-p', String(p)]);
    }
  }

  async applyProcessIonice(pid, ioClass, level, authSession = null) {
    const p = safeProcessPid(pid);
    const cls = safeNumber(ioClass, { integer: true });
    const lvl = safeNumber(level, { integer: true });
    if (p == null) return { success: false, error: 'Invalid pid' };
    if (![1, 2, 3].includes(cls)) {
      return { success: false, error: 'I/O class must be 1=real-time, 2=best-effort, 3=idle' };
    }
    if (lvl == null || lvl < 0 || lvl > 7) return { success: false, error: 'Level must be 0-7' };
    const args = ['-c', String(cls), '-n', String(lvl), '-p', String(p)];
    try {
      await execFileAsync('ionice', args, { timeout: 5000 });
      return { success: true, pid: p, ioClass: cls, level: lvl };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('ionice', args);
    }
  }

  async applyCpulimit(pid, percent, authSession = null) {
    const p = safeProcessPid(pid);
    const lim = safeNumber(percent);
    if (p == null) return { success: false, error: 'Invalid pid' };
    if (lim == null || lim < 1 || lim > 100) return { success: false, error: 'Limit must be 1-100%' };
    const args = ['-p', String(p), '-l', String(lim), '-b'];
    try {
      await execFileAsync('cpulimit', args, { timeout: 5000 });
      return { success: true, pid: p, limit: lim, note: 'cpulimit runs in background (-b).' };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('cpulimit', args);
    }
  }

  async setSystemdWatchdog(runtimeSec, rebootSec, authSession = null) {
    // Local validation even for trusted callers: these values land verbatim in
    // a root-owned systemd drop-in, so reject anything but plain durations.
    const durationOk = v => typeof v === 'string' && v.length <= 16 && /^(\d+s|\d+min|0|infinity)$/i.test(v);
    if (!durationOk(runtimeSec) || !durationOk(rebootSec)) {
      return { success: false, error: 'Invalid watchdog duration (expected e.g. "30s", "10min", "0", "infinity")' };
    }
    const dropInDir = '/etc/systemd/system.conf.d';
    const dropIn = `${dropInDir}/pmm-watchdog.conf`;
    const content = `[Manager]\nRuntimeWatchdogSec=${runtimeSec}\nRebootWatchdogSec=${rebootSec}\n`;
    try {
      await fs.mkdir(dropInDir, { recursive: true });
      await fs.writeFile(dropIn, content, 'utf8');
      await execFileAsync('systemctl', ['daemon-reload'], { timeout: 15_000 });
      return { success: true, path: dropIn };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
      if (write.success === false) return write;
      const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
      if (reload.success === false) return reload;
      return { success: true, path: dropIn };
    }
  }
}

export default new DesktopStabilityTuningService();
