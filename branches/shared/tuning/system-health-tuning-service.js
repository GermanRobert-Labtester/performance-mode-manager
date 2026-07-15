// Mutations: journal vacuum, journald limits, USB autosuspend, coredumps, MOTD, package cleanup, DoT.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { recommendDnsOverTls } from '../monitoring/system-health-intelligence.js';

const execFileAsync = promisify(execFile);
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
      const tmp = path.join(CONFIG_DIR, 'journald-limits.conf');
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      await fs.writeFile(tmp, content, 'utf8');
      const result = await authSession.runPrivileged('bash', ['-c',
        `mkdir -p ${dropInDir} && cp ${tmp} ${dropIn} && systemctl restart systemd-journald`]);
      return result?.success ? { success: true, path: dropIn } : result;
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
      // control ($1) and the validated path ($2) are passed as argv — never
      // interpolated into the root shell string.
      return authSession.runPrivileged('bash', ['-c', 'printf "%s" "$1" > "$2"', 'pmm-usb', control, sysfsPath]);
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
      const tmp = path.join(CONFIG_DIR, `usb-${deviceKey}.rules`);
      await fs.writeFile(tmp, rule, 'utf8');
      return authSession.runPrivileged('bash', ['-c',
        `cp ${tmp} ${rulePath} && udevadm control --reload-rules`]);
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
      const tmp = path.join(CONFIG_DIR, 'coredump-limits.conf');
      await fs.writeFile(tmp, content, 'utf8');
      return authSession.runPrivileged('bash', ['-c',
        `mkdir -p /etc/systemd/coredump.conf.d && cp ${tmp} ${dropIn}`]);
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
      const result = await authSession.runPrivileged('bash', ['-c',
        `cp ${MOTD_PATH} ${MOTD_PROFILE_D} && chmod 755 ${MOTD_PROFILE_D}`]);
      return result?.success
        ? { success: true, path: MOTD_PROFILE_D, userCopy: MOTD_PATH }
        : { success: true, path: MOTD_PATH, note: 'Profile.d install failed — user copy available.' };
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
      const tmp = path.join(CONFIG_DIR, 'resolved-dot.conf');
      await fs.writeFile(tmp, content, 'utf8');
      return authSession.runPrivileged('bash', ['-c',
        `mkdir -p /etc/systemd/resolved.conf.d && cp ${tmp} ${dropIn} && systemctl restart systemd-resolved`]);
    }
  }
}

export default new SystemHealthTuningService();