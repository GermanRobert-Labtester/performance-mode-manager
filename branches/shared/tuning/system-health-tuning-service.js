// Mutations: journal vacuum, journald limits, USB autosuspend, coredumps, MOTD, package cleanup, DoT.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { recommendDnsOverTls } from '../monitoring/system-health-intelligence.js';
import { writePrivilegedFile } from './privileged-file-write.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const MOTD_PATH = path.join(CONFIG_DIR, 'pmm-health-motd.sh');
const MOTD_PROFILE_D = '/etc/profile.d/pmm-health-motd.sh';

const PACKAGE_CLEAN_COMMANDS = Object.freeze({
  dnf: ['dnf', 'clean', 'all'],
  'dnf-autoremove': ['dnf', 'autoremove', '-y'],
  'flatpak-unused': ['flatpak', 'uninstall', '--unused', '-y'],
});

export class SystemHealthTuningService {
  async vacuumJournal(size = '500M', authSession = null) {
    const safe = /^[\d.]+[KMGT]?$/i.test(size) ? size : '500M';
    const args = ['--rotate', `--vacuum-size=${safe}`];
    try {
      await execFileAsync('journalctl', args, { timeout: 120_000 });
      return { success: true, vacuumSize: safe };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('journalctl', args);
    }
  }

  async setJournaldMaxUse(value, authSession = null) {
    if (!/^[\d.]+[KMGT]?$/i.test(String(value ?? ''))) {
      return { success: false, error: 'Invalid size (e.g. 500M, 2G)' };
    }
    const dropInDir = '/etc/systemd/journald.conf.d';
    const dropIn = `${dropInDir}/pmm-limits.conf`;
    const content = `[Journal]\nSystemMaxUse=${value}\n`;
    try {
      await fs.mkdir(dropInDir, { recursive: true });
      await fs.writeFile(dropIn, content, 'utf8');
      await execFileAsync('systemctl', ['restart', 'systemd-journald'], { timeout: 30_000 });
      return { success: true, path: dropIn };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
      if (write.success === false) return write;
      const restart = await authSession.runPrivileged('systemctl', ['restart', 'systemd-journald']);
      if (restart.success === false) return restart;
      return { success: true, path: dropIn };
    }
  }

  async setUsbAutosuspend(sysfsPath, enable, authSession = null) {
    const control = enable ? 'auto' : 'on';
    if (!/^\/sys\/bus\/usb\/devices\/[\w.-]+\/power\/control$/.test(sysfsPath)) {
      return { success: false, error: 'Invalid USB sysfs path' };
    }
    try {
      await fs.writeFile(sysfsPath, control, 'utf8');
      return { success: true, path: sysfsPath, control };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, sysfsPath, `${control}\n`);
      return write.success === false
        ? write
        : { success: true, path: sysfsPath, control };
    }
  }

  async writeUsbAutosuspendUdevRule(deviceKey, enable, authSession = null) {
    const [vendor, product] = String(deviceKey ?? '').split(':');
    if (!/^[0-9a-f]{4}$/i.test(vendor) || !/^[0-9a-f]{4}$/i.test(product)) {
      return { success: false, error: 'Invalid USB id (expected vvvv:pppp)' };
    }
    const control = enable ? 'auto' : 'on';
    const rule = `ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="${vendor}", ATTR{idProduct}=="${product}", TEST=="power/control", ATTR{power/control}="${control}"\n`;
    const rulePath = `/etc/udev/rules.d/99-pmm-usb-${deviceKey.replace(':', '-')}.rules`;
    try {
      await fs.writeFile(rulePath, rule, 'utf8');
      await execFileAsync('udevadm', ['control', '--reload-rules'], { timeout: 10_000 });
      return { success: true, path: rulePath };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, rulePath, rule);
      if (write.success === false) return write;
      const reload = await authSession.runPrivileged('udevadm', ['control', '--reload-rules']);
      if (reload.success === false) return reload;
      return { success: true, path: rulePath };
    }
  }

  async purgeCoredumps(authSession = null) {
    try {
      await execFileAsync('coredumpctl', ['purge'], { timeout: 60_000 });
      return { success: true };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('coredumpctl', ['purge']);
    }
  }

  async updateCoredumpConf(patch = {}, authSession = null) {
    const allowed = ['ProcessSizeMax', 'ExternalSizeMax', 'MaxUse', 'KeepFree'];
    const lines = ['[Coredump]'];
    for (const key of allowed) {
      if (patch[key] != null) lines.push(`${key}=${patch[key]}`);
    }
    if (lines.length === 1) return { success: false, error: 'No valid fields' };
    const dropIn = '/etc/systemd/coredump.conf.d/pmm-limits.conf';
    const content = `${lines.join('\n')}\n`;
    try {
      await fs.mkdir('/etc/systemd/coredump.conf.d', { recursive: true });
      await fs.writeFile(dropIn, content, 'utf8');
      return { success: true, path: dropIn };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
      if (write.success === false) return write;
      return { success: true, path: dropIn };
    }
  }

  async installMotdScript(scriptBody, authSession = null) {
    const body = String(scriptBody ?? '').trim();
    if (!body.startsWith('#!/')) return { success: false, error: 'Invalid MOTD script' };
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(MOTD_PATH, body, { mode: 0o755 });
    try {
      await fs.writeFile(MOTD_PROFILE_D, body, { mode: 0o755 });
      return { success: true, path: MOTD_PROFILE_D, userCopy: MOTD_PATH };
    } catch (error) {
      if (!authSession) {
        return { success: true, path: MOTD_PATH, note: 'User copy only — install to /etc/profile.d/ requires root.' };
      }
      const write = await writePrivilegedFile(authSession, MOTD_PROFILE_D, body);
      if (write.success === false) {
        return { success: true, path: MOTD_PATH, note: 'Profile.d install failed — user copy available.' };
      }
      const chmod = await authSession.runPrivileged('chmod', ['755', MOTD_PROFILE_D]);
      if (chmod.success === false) {
        return { success: true, path: MOTD_PATH, note: 'Profile.d chmod failed — user copy available.' };
      }
      return { success: true, path: MOTD_PROFILE_D, userCopy: MOTD_PATH };
    }
  }

  async cleanPackageCache(category, authSession = null) {
    const cmd = PACKAGE_CLEAN_COMMANDS[category];
    if (!cmd) return { success: false, error: 'Unknown cache category' };
    try {
      await execFileAsync(cmd[0], cmd.slice(1), { timeout: 300_000 });
      return { success: true, category };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged(cmd[0], cmd.slice(1));
    }
  }

  async applyDnsOverTls(provider = 'cloudflare', authSession = null) {
    const rec = recommendDnsOverTls(provider);
    const dropIn = '/etc/systemd/resolved.conf.d/pmm-dot.conf';
    const content = `[Resolve]\nDNS=${rec.dns}\nDNSOverTLS=${rec.dot}\n`;
    try {
      await fs.mkdir('/etc/systemd/resolved.conf.d', { recursive: true });
      await fs.writeFile(dropIn, content, 'utf8');
      await execFileAsync('systemctl', ['restart', 'systemd-resolved'], { timeout: 15_000 });
      return { success: true, path: dropIn, provider };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
      if (write.success === false) return write;
      const restart = await authSession.runPrivileged('systemctl', ['restart', 'systemd-resolved']);
      if (restart.success === false) return restart;
      return { success: true, path: dropIn, provider };
    }
  }
}

export default new SystemHealthTuningService();
