// Forces two distinct, fresh, graphical authentications, then runs the real
// privileged command reusing the second authentication's still-valid sudo
// credential cache. See docs/superpowers/specs/2026-07-15-sensitive-action-
// flow-and-kernel-params-design.md for why this needed no custom PolicyKit
// policy file: a graphical askpass helper (ksshaskpass) plus sudo's own
// timestamp cache is enough, with pkexec as a fallback when no askpass
// helper is installed.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';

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
    const askpass = await this.getAskpassPath();
    try {
      const { stdout, stderr } = askpass
        ? await this.execSudo([command, ...args])
        : await this.execPkexec([command, ...args]);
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
