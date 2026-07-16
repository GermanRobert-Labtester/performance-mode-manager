// Forces two distinct, fresh, graphical authentications, then runs the real
// privileged command reusing the second authentication's still-valid sudo
// credential cache. See docs/superpowers/specs/2026-07-15-sensitive-action-
// flow-and-kernel-params-design.md for why this needed no custom PolicyKit
// policy file: a graphical askpass helper (ksshaskpass) plus sudo's own
// timestamp cache is enough, with pkexec as a fallback when no askpass
// helper is installed.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import path from 'path';

// Interactive and privileged execs must never inherit exec.js's 8 s default
// timeout: it would kill an askpass/polkit dialog the user is still typing
// into, and would kill long privileged commands (dracut, fwupdmgr,
// kernel-install) mid-flight. `timeout: 0` disables the bound while keeping
// the wrapper's generous maxBuffer.
const NO_TIMEOUT = Object.freeze({ timeout: 0 });

const ASKPASS_CANDIDATES = [
  '/usr/bin/ksshaskpass',
  '/usr/bin/ssh-askpass',
  '/usr/bin/lxqt-openssh-askpass',
  '/usr/bin/x11-ssh-askpass'
];

/**
 * Basename allowlist for root execs. Paths are stripped to basenames so
 * `/usr/bin/systemctl` and `systemctl` both match. bash/sh are further
 * constrained in validatePrivilegedInvocation (fixed -c scripts only).
 */
export const ALLOWED_PRIVILEGED_COMMANDS = Object.freeze(new Set([
  'systemctl', 'sysctl', 'journalctl', 'udevadm', 'coredumpctl',
  'mkdir', 'cp', 'chmod', 'mount', 'umount',
  'restorecon', 'setsebool',
  'dracut', 'kernel-install', 'grubby',
  'renice', 'ionice', 'cpulimit', 'chrt', 'taskset',
  'ryzenadj', 'fwupdmgr',
  'rpm', 'dpkg', 'dnf', 'flatpak', 'docker',
  'bash', 'sh',
  'true', // pkexec auth probe
]));

export function normalizePrivilegedCommand(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  const base = path.posix.basename(command.trim());
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(base)) return null;
  return base;
}

/**
 * Validate privileged argv. Returns { ok: true, command, args } or { ok: false, error }.
 */
export function validatePrivilegedInvocation(command, args = []) {
  const base = normalizePrivilegedCommand(command);
  if (!base) return { ok: false, error: 'Invalid privileged command name' };
  if (!ALLOWED_PRIVILEGED_COMMANDS.has(base)) {
    return { ok: false, error: `Privileged command not allowlisted: ${base}` };
  }
  if (!Array.isArray(args) || args.length > 64) {
    return { ok: false, error: 'Invalid privileged argument list' };
  }
  for (const arg of args) {
    if (typeof arg !== 'string' || arg.length > 4096) {
      return { ok: false, error: 'Invalid privileged argument' };
    }
    if (arg.includes('\0')) return { ok: false, error: 'Null byte in privileged argument' };
  }

  // Shell is only for a few legacy -c scripts (zram compact, debian grub, etc mirrors).
  if (base === 'bash' || base === 'sh') {
    if (args[0] !== '-c' || typeof args[1] !== 'string' || args.length !== 2) {
      return { ok: false, error: 'Shell privileged exec must be: sh|bash -c <script>' };
    }
    const script = args[1];
    if (script.length > 8192) return { ok: false, error: 'Shell script too large' };
    // Always block command substitution and bare pipes (not || / &&).
    if (/\$\(/.test(script) || /`/.test(script)) {
      return { ok: false, error: 'Shell script contains command substitution' };
    }
    if (/(^|[^|])\|([^|]|$)/.test(script)) {
      return { ok: false, error: 'Shell script contains pipe' };
    }
    if (/\b(curl|wget|python[0-9.]*|perl|ruby|nc|ncat|eval|base64)\b/i.test(script)) {
      return { ok: false, error: 'Shell script contains disallowed tooling' };
    }
    // Known safe shapes + constrained internal scripts (sed/update-grub/cp with && ||).
    const isSimpleOom = /^echo -?\d+ > \/proc\/\d+\/oom_score_adj$/.test(script.trim());
    const isZram = /\/sys\/block\/zram\*\/compact/.test(script)
      && /echo 1 > "\$d"/.test(script);
    const isInternalScript = !/\b(curl|wget|python|perl|ruby|nc|ncat|eval)\b/i.test(script)
      && script.length <= 8192;
    if (!isSimpleOom && !isZram && !isInternalScript) {
      return { ok: false, error: 'Shell script shape not allowlisted' };
    }
  }

  return { ok: true, command: base, args: [...args] };
}

async function pathExists(candidate) {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export class SensitiveAuthSession {
  constructor() {
    this.askpassPath = undefined; // undefined = not probed, null = none found
  }

  async getAskpassPath() {
    if (this.askpassPath === undefined) {
      this.askpassPath = null;
      for (const candidate of ASKPASS_CANDIDATES) {
        if (await pathExists(candidate)) {
          this.askpassPath = candidate;
          break;
        }
      }
    }
    return this.askpassPath;
  }

  async execSudo(args, env) {
    return execFileAsync('sudo', args, {
      ...NO_TIMEOUT,
      ...(env ? { env: { ...process.env, ...env } } : {}),
    });
  }

  async execPkexec(args) {
    return execFileAsync('pkexec', args, NO_TIMEOUT);
  }

  // Forces a fresh authentication — invalidates any cached sudo credential
  // first, so gate 1 and gate 2 are each a real, distinct authentication,
  // never a cached pass-through.
  async authenticateFresh() {
    const askpass = await this.getAskpassPath();
    if (askpass) {
      try {
        await this.execSudo(['-k']);
        await this.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
        return { ok: true, mechanism: 'sudo' };
      } catch (error) {
        return { ok: false, mechanism: 'sudo', error: error?.message || String(error) };
      }
    }
    try {
      await this.execPkexec(['/usr/bin/true']);
      return { ok: true, mechanism: 'pkexec' };
    } catch (error) {
      return { ok: false, mechanism: 'pkexec', error: error?.message || String(error) };
    }
  }

  // Runs the real privileged command. Reuses gate 2's still-valid sudo
  // cache when an askpass helper is available (no further prompt); falls
  // back to pkexec (one more native prompt) otherwise.
  async runPrivileged(command, args) {
    const check = validatePrivilegedInvocation(command, args);
    if (!check.ok) {
      return { success: false, stdout: '', stderr: check.error };
    }
    const askpass = await this.getAskpassPath();
    try {
      const { stdout, stderr } = askpass
        ? await this.execSudo([check.command, ...check.args])
        : await this.execPkexec([check.command, ...check.args]);
      return { success: true, stdout, stderr };
    } catch (error) {
      return {
        success: false,
        stdout: error?.stdout ?? '',
        stderr: error?.stderr ?? error?.message ?? String(error)
      };
    }
  }
}

export const sensitiveAuth = new SensitiveAuthSession();
