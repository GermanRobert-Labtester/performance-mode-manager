// Mutations: journal vacuum, journald limits, USB autosuspend, coredumps, MOTD, package cleanup, DoT.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import { writePrivilegedFile } from './privileged-file-write.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  asDnsDotProvider,
  asJournalMaxUse,
  asJournalVacuumSize,
  asMotdScript,
  asPackageCacheCategory,
  asUsbDeviceId,
  asUsbSysfsPath,
} from '../ipc-contracts/system-health.js';
import {
  writeUsbUdevRule,
  buildCoredumpConf,
  installMotd,
  applyDotConfig,
  setJournaldMaxUseImpl,
} from './system-health-helpers.js';

type PackageCacheCategory = 'dnf' | 'dnf-autoremove' | 'flatpak-unused';
type CommandTuple = readonly [string, ...string[]];

const PACKAGE_CLEAN_COMMANDS: Readonly<Record<PackageCacheCategory, CommandTuple>> = Object.freeze({
  dnf: ['dnf', 'clean', 'all'],
  'dnf-autoremove': ['dnf', 'autoremove', '-y'],
  'flatpak-unused': ['flatpak', 'uninstall', '--unused', '-y'],
});

function isPackageCacheCategory(value: unknown): value is PackageCacheCategory {
  return value === 'dnf' || value === 'dnf-autoremove' || value === 'flatpak-unused';
}

export class SystemHealthTuningService {
  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async vacuumJournal(size: unknown = '500M', authSession: PrivilegedCommandRunner | null = null) {
    const safe = asJournalVacuumSize(size) ?? '500M';
    const args = ['--rotate', `--vacuum-size=${safe}`];
    try {
      await execFileAsync('journalctl', args, { timeout: 120_000 });
      return { success: true, vacuumSize: safe };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('journalctl', args);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async setJournaldMaxUse(value: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const safeValue = asJournalMaxUse(value);
    if (!safeValue) return { success: false, error: 'Invalid size (e.g. 500M, 2G)' };
    return setJournaldMaxUseImpl(safeValue, authSession);
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async setUsbAutosuspend(
    sysfsPath: unknown,
    enable: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const safePath = asUsbSysfsPath(sysfsPath);
    const control = enable ? 'auto' : 'on';
    if (!safePath || typeof enable !== 'boolean') {
      return { success: false, error: 'Invalid USB sysfs path' };
    }
    try {
      await fs.writeFile(safePath, control, 'utf8');
      return { success: true, path: safePath, control };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const write = await writePrivilegedFile(authSession, safePath, `${control}\n`);
      return write.success === false ? write : { success: true, path: safePath, control };
    }
  }

  async writeUsbAutosuspendUdevRule(
    deviceKey: unknown,
    enable: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    const safeDeviceKey = asUsbDeviceId(deviceKey);
    if (!safeDeviceKey || typeof enable !== 'boolean') {
      return { success: false, error: 'Invalid USB id (expected vvvv:pppp)' };
    }
    return writeUsbUdevRule(safeDeviceKey, enable, authSession);
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async purgeCoredumps(authSession: PrivilegedCommandRunner | null = null) {
    try {
      await execFileAsync('coredumpctl', ['purge'], { timeout: 60_000 });
      return { success: true };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('coredumpctl', ['purge']);
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async updateCoredumpConf(patch: unknown = {}, authSession: PrivilegedCommandRunner | null = null) {
    const content = buildCoredumpConf(patch);
    if (!content) return { success: false, error: 'No valid fields' };
    const dropIn = '/etc/systemd/coredump.conf.d/pmm-limits.conf';
    try {
      await fs.mkdir('/etc/systemd/coredump.conf.d', { recursive: true });
      await fs.writeFile(dropIn, content, 'utf8');
      return { success: true, path: dropIn };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
      return write.success === false ? write : { success: true, path: dropIn };
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async installMotdScript(scriptBody: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const validated = asMotdScript(scriptBody);
    if (!validated) return { success: false, error: 'Invalid MOTD script' };
    return installMotd(validated.trim(), authSession);
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async cleanPackageCache(category: unknown, authSession: PrivilegedCommandRunner | null = null) {
    const safeCategory = asPackageCacheCategory(category);
    if (!isPackageCacheCategory(safeCategory)) return { success: false, error: 'Unknown cache category' };
    const cmd = PACKAGE_CLEAN_COMMANDS[safeCategory];
    try {
      await execFileAsync(cmd[0], cmd.slice(1), { timeout: 300_000 });
      return { success: true, category: safeCategory };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged(cmd[0], cmd.slice(1));
    }
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyDnsOverTls(provider: unknown = 'cloudflare', authSession: PrivilegedCommandRunner | null = null) {
    const safeProvider = asDnsDotProvider(provider);
    if (!safeProvider) return { success: false, error: 'Unknown DNS-over-TLS provider' };
    return applyDotConfig(safeProvider, authSession);
  }
}

export default new SystemHealthTuningService();
