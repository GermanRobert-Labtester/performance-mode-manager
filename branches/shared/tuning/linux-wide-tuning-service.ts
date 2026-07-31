// Memory and MAC remediations: OOM drop-ins, sysctl, restorecon, setsebool.
import fs from 'fs/promises';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import { asServiceName } from '../ipc-validate.js';
import { OOM_PROTECTION_LEVELS } from '../monitoring/memory-management-intelligence.js';
import { suggestOomProtectionDropin } from '../monitoring/memory-management-intelligence.js';
import type { OomProtectionLevel } from '../monitoring/memory-management-intelligence.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';

const SELINUX_BOOL = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const RESTORECON_ROOTS = Object.freeze(['/var/', '/home/', '/etc/', '/usr/', '/opt/', '/srv/']);

/**
 * restorecon targets live outside the sysfs/proc read roots used by
 * assertSafeSystemPath. Validate independently: absolute, no traversal,
 * under an allowed filesystem root.
 */
const RESTORECON_DENY = Object.freeze([
  '/etc/shadow', '/etc/gshadow', '/etc/passwd', '/etc/sudoers',
  '/etc/ssh', '/usr/bin/sudo', '/usr/bin/pkexec', '/usr/sbin/unix_chkpwd',
]);

function hasUnsafePathChars(filePath: string): boolean {
  return filePath.includes('\0') || filePath.includes('\n') || filePath.includes('\r');
}

export function validRestoreconPath(filePath: unknown): string | null {
  if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 512) return null;
  if (!filePath.startsWith('/') || hasUnsafePathChars(filePath)) return null;
  const normalized = path.posix.normalize(filePath);
  if (normalized !== filePath || normalized === '/' || normalized.includes('..')) return null;
  const underRoot = RESTORECON_ROOTS.some(
    root => normalized === root.slice(0, -1) || normalized.startsWith(root),
  );
  if (!underRoot) return null;
  const denied = RESTORECON_DENY.some(d => normalized === d || normalized.startsWith(`${d}/`));
  return denied ? null : normalized;
}

function oomLevel(value: unknown): OomProtectionLevel {
  return value === 'hard' || value === 'immune' ? value : 'soft';
}

function integer(value: unknown): number {
  return typeof value === 'number' ? Math.trunc(value) : Number.parseInt(String(value ?? ''), 10);
}

export class LinuxWideTuningService {
  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyOomScoreAdjust(
    serviceName: unknown,
    level: unknown = 'soft',
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const name = asServiceName(serviceName);
    if (!name) return { success: false, error: 'Invalid service name' };
    const safeLevel = oomLevel(level);
    const cfg = OOM_PROTECTION_LEVELS[safeLevel];
    const dropin = suggestOomProtectionDropin(name, safeLevel);
    const dropInPath = dropin.dropinPath;
    if (dropin.valid === false) return { success: false, error: dropin.error };
    if (!dropInPath) return { success: false, error: 'Invalid drop-in path' };
    return writeOomDropIn(name, dropInPath, dropin.contents, cfg.oomScoreAdjust, authSession);
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async setProcessOomScoreAdj(
    pid: unknown,
    scoreAdj: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const p = integer(pid);
    const adj = integer(scoreAdj);
    if (!Number.isFinite(p) || p <= 0) return { success: false, error: 'Invalid pid' };
    if (!Number.isFinite(adj) || adj < -1000 || adj > 1000) {
      return { success: false, error: 'OOM score adjust must be -1000..1000' };
    }
    const target = `/proc/${p}/oom_score_adj`;
    try {
      await fs.writeFile(target, String(adj), 'utf8');
      return { success: true, pid: p, oomScoreAdj: adj };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      // Privileged file write (path allowlisted for /proc/<pid>/oom_score_adj).
      const write = await writePrivilegedFile(authSession, target, `${adj}\n`);
      return write.success === false
        ? write
        : { success: true, pid: p, oomScoreAdj: adj };
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyRestorecon(filePath: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const safe = validRestoreconPath(filePath);
    if (!safe) return { success: false, error: 'Invalid or disallowed path for restorecon' };
    try {
      await execFileAsync('restorecon', ['-Rv', safe], { timeout: 120_000 });
      return { success: true, path: safe };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('restorecon', ['-Rv', safe]);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applySetsebool(
    booleanName: unknown,
    value: unknown = true,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const name = String(booleanName ?? '').trim();
    if (!SELINUX_BOOL.test(name)) return { success: false, error: 'Invalid SELinux boolean name' };
    const flag = value ? 'on' : 'off';
    const args = ['-P', name, flag];
    try {
      await execFileAsync('setsebool', args, { timeout: 30_000 });
      return { success: true, boolean: name, value: flag };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('setsebool', args);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async setMinFreeKbytes(value: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const kb = integer(value);
    if (!Number.isFinite(kb) || kb < 1024 || kb > 10_485_760) {
      return { success: false, error: 'min_free_kbytes out of range' };
    }
    try {
      await execFileAsync('sysctl', ['-w', `vm.min_free_kbytes=${kb}`], { timeout: 10_000 });
      return { success: true, value: kb };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('sysctl', ['-w', `vm.min_free_kbytes=${kb}`]);
    }
  }
}

async function writeOomDropIn(
  name: string,
  dropInPath: string,
  contents: string,
  oomScoreAdjust: number,
  authSession: PrivilegedCommandRunner | null,
) {
  try {
    await fs.mkdir(`/etc/systemd/system/${name}.service.d`, { recursive: true });
    await fs.writeFile(dropInPath, contents, 'utf8');
    await execFileAsync('systemctl', ['daemon-reload'], { timeout: 15_000 });
    await execFileAsync('systemctl', ['try-restart', `${name}.service`], { timeout: 15_000 });
    return { success: true as const, path: dropInPath, oomScoreAdjust };
  } catch (error) {
    if (!authSession) return { success: false as const, error: sanitizeErrorMessage(error) };
    const write = await writePrivilegedFile(authSession, dropInPath, contents, { mkdirParent: true });
    if (write.success === false) return write;
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    if (reload.success === false) return reload;
    await authSession.runPrivileged('systemctl', ['try-restart', `${name}.service`]);
    return { success: true as const, path: dropInPath, oomScoreAdjust };
  }
}

export default new LinuxWideTuningService();
