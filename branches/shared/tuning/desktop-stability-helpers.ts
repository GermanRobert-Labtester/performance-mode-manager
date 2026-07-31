// Desktop stability free functions (complexity split).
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

export function safeProcessPid(pid: unknown): number | null {
  const value = typeof pid === 'number'
    ? pid
    : (typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : Number.NaN);
  return Number.isSafeInteger(value) && value > 1 ? value : null;
}

export function safeNumber(value: unknown, { integer = false }: { readonly integer?: boolean } = {}): number | null {
  const numeric = typeof value === 'number'
    ? value
    : (typeof value === 'string' && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)
      ? Number(value)
      : Number.NaN);
  return Number.isFinite(numeric) && (!integer || Number.isInteger(numeric)) ? numeric : null;
}

export function isSchedulerPresetId(value: unknown): value is SchedulerPresetId {
  return typeof value === 'string' && Object.hasOwn(SCHEDULER_PRESETS, value);
}

export function kernelSysctlError(
  key: unknown,
  value: unknown,
  allowlist: ReadonlySet<string>,
): string | null {
  if (typeof key !== 'string') return 'Unknown or disallowed sysctl';
  const row = [...WATCHDOG_SYSCTLS, ...PANIC_SYSCTLS].find(r => r.key === key);
  if (!row || !allowlist.has(key)) return 'Unknown or disallowed sysctl';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'Invalid value';
  if (row.type === 'bool' && n !== 0 && n !== 1) return 'Bool sysctl must be 0 or 1';
  return null;
}

export function validateKernelSysctl(
  key: unknown,
  value: unknown,
  allowlist: ReadonlySet<string>,
): { ok: false; error: string } | { ok: true; key: string; n: number; path: string } {
  const error = kernelSysctlError(key, value, allowlist);
  if (error || typeof key !== 'string') return { ok: false, error: error ?? 'Invalid sysctl' };
  const row = [...WATCHDOG_SYSCTLS, ...PANIC_SYSCTLS].find(r => r.key === key);
  if (!row) return { ok: false, error: 'Unknown or disallowed sysctl' };
  try {
    const safe = assertSafeSystemPath(row.path, { forWrite: true });
    return { ok: true, key, n: Number(value), path: safe };
  } catch (err) {
    return { ok: false, error: sanitizeErrorMessage(err) };
  }
}

export async function writeSystemdWatchdog(
  runtimeSec: string,
  rebootSec: string,
  authSession: PrivilegedCommandRunner | null,
) {
  const dropInDir = '/etc/systemd/system.conf.d';
  const dropIn = `${dropInDir}/pmm-watchdog.conf`;
  const content = `[Manager]\nRuntimeWatchdogSec=${runtimeSec}\nRebootWatchdogSec=${rebootSec}\n`;
  try {
    await fs.mkdir(dropInDir, { recursive: true });
    await fs.writeFile(dropIn, content, 'utf8');
    await execFileAsync('systemctl', ['daemon-reload'], { timeout: 15_000 });
    return { success: true as const, path: dropIn };
  } catch (error) {
    if (!authSession) return { success: false as const, error: sanitizeErrorMessage(error) };
    const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
    if (write.success === false) return write;
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    if (reload.success === false) return reload;
    return { success: true as const, path: dropIn };
  }
}

