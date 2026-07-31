// Process/service method bodies attached onto TuningService.
import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import {
  canonicalProcessName,
  isKillableProcessName,
  isProtectedProcessName,
  normalizeKillableProcessName,
} from './process-policy.js';
import { invalidateCaches } from '../perf/events.js';
import {
  killProcessDenial,
  type PrivilegedResult,
  type ProcessIdentity,
  type TuningProcessHost,
} from './tuning-service-priv.js';
import { sanitizeErrorMessage } from '../safe-path.js';

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorCode(error: unknown): string | number | undefined {
  if (!isRecord(error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}

export const tuningProcessMethods = {
  async stopService(this: TuningProcessHost, name: unknown): Promise<PrivilegedResult> {
    if (!this.validateServiceName(name)) {
      return { success: false, error: `Service is not allowed: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['stop', `${name}.service`]);
      invalidateCaches('services', { name, action: 'stop' });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  },

  async startService(this: TuningProcessHost, name: unknown): Promise<PrivilegedResult> {
    if (!this.validateServiceName(name)) {
      return { success: false, error: `Service is not allowed: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['start', `${name}.service`]);
      invalidateCaches('services', { name, action: 'start' });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  },

  async isServiceActive(this: TuningProcessHost, name: unknown): Promise<boolean | null> {
    if (!this.validateServiceName(name)) return null;
    try {
      await execFileAsync('systemctl', ['is-active', '--quiet', `${name}.service`]);
      return true;
    } catch (error: unknown) {
      // systemctl uses exit 3 for a known inactive unit. Other failures (for
      // example no system bus) must not be mistaken for a safe inactive state.
      if (errorCode(error) === 3) return false;
      return null;
    }
  },

  async readProcessIdentity(this: TuningProcessHost, pid: unknown): Promise<ProcessIdentity | null> {
    const pidNumber = Number(pid);
    if (!Number.isInteger(pidNumber) || pidNumber <= 0) return null;
    try {
      const results = await Promise.allSettled([
        fs.readFile(`/proc/${pidNumber}/status`, 'utf8'),
        fs.readFile(`/proc/${pidNumber}/cmdline`, 'utf8'),
        fs.readFile(`/proc/${pidNumber}/comm`, 'utf8'),
      ]);
      // status is required; cmdline/comm may be empty for short-lived processes.
      if (results[0].status !== 'fulfilled' || typeof results[0].value !== 'string') {
        return null;
      }
      const status = results[0].value;
      const cmdline = results[1].status === 'fulfilled' ? results[1].value : '';
      const comm = results[2].status === 'fulfilled' ? results[2].value : '';
      const uidMatch = /^Uid:\s+(\d+)/m.exec(status);
      const argv = String(cmdline).split('\0').filter(part => part.length > 0);
      const command = argv.join(' ').trim() || String(comm).trim();
      if (!command) return null;
      return { uid: uidMatch ? Number(uidMatch[1]) : null, command };
    } catch {
      return null;
    }
  },

  async killProcess(this: TuningProcessHost, pid: unknown): Promise<Record<string, unknown>> {
    const denial = await killProcessDenial(this, pid);
    if (denial) return denial;
    const pidNumber = Number(pid);
    try {
      process.kill(pidNumber, 'SIGTERM');
      // Drop process samples so the next UI poll doesn't show a zombie row.
      invalidateCaches('processes', { pid: pidNumber });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  },

  isProtectedProcess(this: TuningProcessHost, name: unknown): boolean {
    return isProtectedProcessName(name);
  },

  isKillableProcess(this: TuningProcessHost, name: unknown): boolean {
    return isKillableProcessName(name);
  },

  async killProcessesByPattern(this: TuningProcessHost, pattern: unknown): Promise<Record<string, unknown>> {
    const canonical = normalizeKillableProcessName(pattern);
    if (!canonical) return { success: false, error: `Process target is not allowed: ${pattern}` };

    try {
      const candidates = (await this.monitor.sampleProcesses())
        .filter((proc) => canonicalProcessName(proc.name) === canonical);
      if (candidates.length === 0) return { success: true, skipped: true, killed: 0 };

      const warnings = [];
      let killed = 0;
      for (const proc of candidates) {
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings, error: warnings.join('; ') };
    } catch (error) {
      return { success: false, error: errorMessage(error), killed: 0 };
    }
  },

  async killHighResourceBackgroundProcesses(this: TuningProcessHost, cpuThreshold: number = 3): Promise<Record<string, unknown>> {
    const warnings = [];
    let killed = 0;
    try {
      const processes = await this.monitor.getProcesses();
      for (const proc of processes) {
        if (proc.cpu < cpuThreshold || !this.isKillableProcess(proc.name)) continue;
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings, error: warnings.join('; ') };
    } catch (error) {
      return { success: false, error: errorMessage(error), killed, warnings };
    }
  },
};
