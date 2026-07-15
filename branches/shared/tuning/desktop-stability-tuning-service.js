// Apply watchdog/panic sysctls, scheduler presets, nice/ionice/cpulimit, systemd watchdog drop-in.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import kernelTuning from '../monitoring/kernel-tuning-service.js';
import {
  WATCHDOG_SYSCTLS,
  PANIC_SYSCTLS,
  SCHEDULER_PRESETS,
} from '../monitoring/desktop-stability-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';

const execFileAsync = promisify(execFile);
const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');

const ALLOWED_WATCHDOG = new Set(WATCHDOG_SYSCTLS.map(r => r.key));
const ALLOWED_PANIC = new Set(PANIC_SYSCTLS.map(r => r.key));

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
      // Value ($1) and the validated path ($2) are passed as argv — never
      // interpolated into the root shell string.
      return authSession.runPrivileged('bash', ['-c', 'printf "%s\\n" "$1" > "$2"', 'pmm-sysctl', String(n), safe]);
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
    const p = Number.parseInt(pid, 10);
    const n = Number.parseInt(nice, 10);
    if (!Number.isSafeInteger(p) || p <= 1) return { success: false, error: 'Invalid pid' };
    if (!Number.isFinite(n) || n < -20 || n > 19) return { success: false, error: 'Invalid nice (-20..19)' };
    try {
      await execFileAsync('renice', [String(n), '-p', String(p)], { timeout: 5000 });
      return { success: true, pid: p, nice: n };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('renice', [String(n), '-p', String(p)]);
    }
  }

  async applyProcessIonice(pid, ioClass, level, authSession = null) {
    const p = Number.parseInt(pid, 10);
    const cls = Number.parseInt(ioClass, 10);
    const lvl = Number.parseInt(level, 10);
    if (!Number.isSafeInteger(p) || p <= 1) return { success: false, error: 'Invalid pid' };
    if (![1, 2, 3].includes(cls)) {
      return { success: false, error: 'I/O class must be 1=real-time, 2=best-effort, 3=idle' };
    }
    if (!Number.isFinite(lvl) || lvl < 0 || lvl > 7) return { success: false, error: 'Level must be 0-7' };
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
    const p = Number.parseInt(pid, 10);
    const lim = Number.parseFloat(percent);
    if (!Number.isSafeInteger(p) || p <= 1) return { success: false, error: 'Invalid pid' };
    if (!Number.isFinite(lim) || lim < 1 || lim > 100) return { success: false, error: 'Limit must be 1-100%' };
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
      const tmp = path.join(CONFIG_DIR, 'systemd-watchdog.conf');
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      await fs.writeFile(tmp, content, 'utf8');
      // Paths are passed as argv ($1..$3) and quoted, never interpolated into
      // the root shell string.
      return authSession.runPrivileged('bash', ['-c',
        'mkdir -p "$1" && cp "$2" "$3" && systemctl daemon-reload', 'pmm-watchdog', dropInDir, tmp, dropIn]);
    }
  }
}

export default new DesktopStabilityTuningService();