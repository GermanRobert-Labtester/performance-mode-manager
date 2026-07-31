// Helpers for SystemHealthTuningService (complexity split).
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { recommendDnsOverTls } from '../monitoring/system-health-intelligence.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  asCoredumpConfPatch,
  asDnsDotProvider,
} from '../ipc-contracts/system-health.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const MOTD_PATH = path.join(CONFIG_DIR, 'pmm-health-motd.sh');
const MOTD_PROFILE_D = '/etc/profile.d/pmm-health-motd.sh';

export async function writeUsbUdevRule(
  safeDeviceKey: string,
  enable: boolean,
  authSession: PrivilegedCommandRunner | null,
) {
  const vendor = safeDeviceKey.slice(0, 4);
  const product = safeDeviceKey.slice(5);
  const control = enable ? 'auto' : 'on';
  const rule = `ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="${vendor}", ATTR{idProduct}=="${product}", TEST=="power/control", ATTR{power/control}="${control}"\n`;
  const rulePath = `/etc/udev/rules.d/99-pmm-usb-${safeDeviceKey.replace(':', '-')}.rules`;
  try {
    await fs.writeFile(rulePath, rule, 'utf8');
    await execFileAsync('udevadm', ['control', '--reload-rules'], { timeout: 10_000 });
    return { success: true as const, path: rulePath };
  } catch (error) {
    if (!authSession) return { success: false as const, error: sanitizeErrorMessage(error) };
    const write = await writePrivilegedFile(authSession, rulePath, rule);
    if (write.success === false) return write;
    const reload = await authSession.runPrivileged('udevadm', ['control', '--reload-rules']);
    if (reload.success === false) return reload;
    return { success: true as const, path: rulePath };
  }
}

export function buildCoredumpConf(patch: unknown): string | null {
  const safePatch = asCoredumpConfPatch(patch);
  if (!safePatch) return null;
  const allowed = ['ProcessSizeMax', 'ExternalSizeMax', 'MaxUse', 'KeepFree'] as const;
  const lines = ['[Coredump]'];
  for (const key of allowed) {
    if (safePatch[key] != null) lines.push(`${key}=${safePatch[key]}`);
  }
  return lines.length === 1 ? null : `${lines.join('\n')}\n`;
}

export async function installMotd(body: string, authSession: PrivilegedCommandRunner | null) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(MOTD_PATH, body, { mode: 0o755 });
  try {
    await fs.writeFile(MOTD_PROFILE_D, body, { mode: 0o755 });
    return { success: true as const, path: MOTD_PROFILE_D, userCopy: MOTD_PATH };
  } catch {
    if (!authSession) {
      return { success: true as const, path: MOTD_PATH, note: 'User copy only — install to /etc/profile.d/ requires root.' };
    }
    const write = await writePrivilegedFile(authSession, MOTD_PROFILE_D, body);
    if (write.success === false) {
      return { success: true as const, path: MOTD_PATH, note: 'Profile.d install failed — user copy available.' };
    }
    const chmod = await authSession.runPrivileged('chmod', ['755', MOTD_PROFILE_D]);
    if (chmod.success === false) {
      return { success: true as const, path: MOTD_PATH, note: 'Profile.d chmod failed — user copy available.' };
    }
    return { success: true as const, path: MOTD_PROFILE_D, userCopy: MOTD_PATH };
  }
}

export async function applyDotConfig(safeProvider: string, authSession: PrivilegedCommandRunner | null) {
  const rec = recommendDnsOverTls(safeProvider);
  const dropIn = '/etc/systemd/resolved.conf.d/pmm-dot.conf';
  const content = `[Resolve]\nDNS=${rec.dns}\nDNSOverTLS=${rec.dot}\n`;
  try {
    await fs.mkdir('/etc/systemd/resolved.conf.d', { recursive: true });
    await fs.writeFile(dropIn, content, 'utf8');
    await execFileAsync('systemctl', ['restart', 'systemd-resolved'], { timeout: 15_000 });
    return { success: true as const, path: dropIn, provider: safeProvider };
  } catch (error) {
    if (!authSession) return { success: false as const, error: sanitizeErrorMessage(error) };
    const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
    if (write.success === false) return write;
    const restart = await authSession.runPrivileged('systemctl', ['restart', 'systemd-resolved']);
    if (restart.success === false) return restart;
    return { success: true as const, path: dropIn, provider: safeProvider };
  }
}

export async function setJournaldMaxUseImpl(
  safeValue: string,
  authSession: PrivilegedCommandRunner | null,
) {
  const dropIn = '/etc/systemd/journald.conf.d/pmm-limits.conf';
  const content = `[Journal]\nSystemMaxUse=${safeValue}\n`;
  try {
    await fs.mkdir(path.dirname(dropIn), { recursive: true });
    await fs.writeFile(dropIn, content, 'utf8');
    await execFileAsync('systemctl', ['restart', 'systemd-journald'], { timeout: 30_000 });
    return { success: true as const, path: dropIn };
  } catch (error) {
    if (!authSession) return { success: false as const, error: sanitizeErrorMessage(error) };
    const write = await writePrivilegedFile(authSession, dropIn, content, { mkdirParent: true });
    if (write.success === false) return write;
    const restart = await authSession.runPrivileged('systemctl', ['restart', 'systemd-journald']);
    if (restart.success === false) return restart;
    return { success: true as const, path: dropIn };
  }
}

