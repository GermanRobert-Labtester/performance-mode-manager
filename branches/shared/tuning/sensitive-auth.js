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

/** Default soft-cache window (maximum safety). Raised only in-session via
 *  developer settings; always resets to 15s on application start. */
export const AUTH_CACHE_MS = 15_000;
export const AUTH_CACHE_DEFAULT_MS = 15_000;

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
 * Leading commands permitted in generic internal `sh|bash -c` chains — the
 * /etc snapshot mirror (mkdir/cp) and the Debian grub editor (sed/update-grub),
 * plus `true` for `|| true` tails. Everything else must match a fixed known
 * shape (oom_score_adj echo, zram compact loop) or is rejected.
 */
const SHELL_CHAIN_COMMANDS = Object.freeze(new Set([
  'mkdir', 'cp', 'sed', 'update-grub', 'true',
]));

function isAllowedShellChain(script) {
  // Generic chains are single-line && / || sequences; newlines and semicolons
  // only appear in the fixed known shapes handled before this check.
  if (/[\r\n;]/.test(script)) return false;
  // No expansion of any kind. $( and backticks are already rejected for every
  // script upstream; this additionally blocks bare variable expansion
  // ($HOME-style), which first-word checks would let through as an argument.
  // The real chains (mkdir/cp mirror, sed/update-grub) are pure literals; the
  // one script that uses "$d" is a fixed shape matched before this check.
  if (/[$`]/.test(script)) return false;
  const segments = script.split(/&&|\|\|/);
  return segments.every(segment => {
    const first = segment.trim().split(/\s+/, 1)[0];
    return Boolean(first) && SHELL_CHAIN_COMMANDS.has(first);
  });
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
    // Known safe shapes, then constrained internal chains (sed/update-grub/cp
    // joined by && / || only). The previous fallback predicate re-tested
    // conditions already rejected above, so it accepted any script — meaning
    // the shape allowlist never actually constrained anything.
    const isSimpleOom = /^echo -?\d+ > \/proc\/\d+\/oom_score_adj$/.test(script.trim());
    const isZram = /\/sys\/block\/zram\*\/compact/.test(script)
      && /echo 1 > "\$d"/.test(script);
    if (!isSimpleOom && !isZram && !isAllowedShellChain(script)) {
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
  constructor({ authCacheMs = AUTH_CACHE_DEFAULT_MS } = {}) {
    this.askpassPath = undefined; // undefined = not probed, null = none found
    /** @type {number} soft-cache window for medium-risk actions */
    this.authCacheMs = Number.isFinite(authCacheMs) && authCacheMs > 0
      ? Math.floor(authCacheMs)
      : AUTH_CACHE_DEFAULT_MS;
    /** @type {'per-tab' | 'app-wide'} */
    this.authCacheScope = 'per-tab';
    /** @type {string} active GUI tab / TUI screen id for per-tab cache */
    this.currentTabId = 'default';
    /** App-wide soft cache expiry (epoch ms) */
    this.authValidUntil = 0;
    /** @type {Map<string, { validUntil: number, mechanism: string | null }>} */
    this.tabCaches = new Map();
    /** @type {string | null} */
    this.lastMechanism = null;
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

  /**
   * Apply session policy from developer settings (never persisted across restarts).
   * @param {{ cacheMs?: number, scope?: 'per-tab'|'app-wide', tabId?: string }} policy
   */
  setAuthPolicy(policy = {}) {
    if (Number.isFinite(policy.cacheMs) && policy.cacheMs > 0) {
      this.authCacheMs = Math.floor(policy.cacheMs);
    }
    if (policy.scope === 'app-wide' || policy.scope === 'per-tab') {
      // Changing scope invalidates existing soft caches for safety.
      if (policy.scope !== this.authCacheScope) this.clearAuthCache();
      this.authCacheScope = policy.scope;
    }
    if (typeof policy.tabId === 'string' && policy.tabId.trim()) {
      this.currentTabId = policy.tabId.trim();
    }
  }

  setCurrentTab(tabId) {
    if (typeof tabId === 'string' && tabId.trim()) {
      this.currentTabId = tabId.trim();
    }
  }

  _tabKey(tabId) {
    return (typeof tabId === 'string' && tabId.trim()) ? tabId.trim() : this.currentTabId || 'default';
  }

  isAuthCacheValid(tabId, now = Date.now()) {
    if (this.authCacheScope === 'app-wide') {
      return now < this.authValidUntil;
    }
    const entry = this.tabCaches.get(this._tabKey(tabId));
    return Boolean(entry && now < entry.validUntil);
  }

  authCacheRemainingMs(tabId, now = Date.now()) {
    if (this.authCacheScope === 'app-wide') {
      return Math.max(0, this.authValidUntil - now);
    }
    const entry = this.tabCaches.get(this._tabKey(tabId));
    return entry ? Math.max(0, entry.validUntil - now) : 0;
  }

  markAuthSuccess(mechanism, tabId, now = Date.now()) {
    const until = now + this.authCacheMs;
    this.lastMechanism = mechanism ?? this.lastMechanism;
    if (this.authCacheScope === 'app-wide') {
      this.authValidUntil = until;
      return;
    }
    this.tabCaches.set(this._tabKey(tabId), {
      validUntil: until,
      mechanism: this.lastMechanism,
    });
  }

  clearAuthCache() {
    this.authValidUntil = 0;
    this.tabCaches.clear();
  }

  /** Reset session policy to maximum safety (call on every application start). */
  resetSessionSafetyDefaults() {
    this.authCacheMs = AUTH_CACHE_DEFAULT_MS;
    this.authCacheScope = 'per-tab';
    this.clearAuthCache();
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

  /**
   * Non-interactive probe: true if sudo still has a live credential timestamp.
   */
  async probeSudoCached() {
    try {
      await this.execSudo(['-n', '-v']);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Soft authentication. Reuses password within authCacheMs for the current
   * scope (per-tab by default, or app-wide when enabled in developer settings).
   *
   * @param {{ force?: boolean, tabId?: string }} [options]
   */
  async authenticate({ force = false, tabId } = {}) {
    if (tabId) this.setCurrentTab(tabId);
    const activeTab = this._tabKey(tabId);

    if (force) return this.authenticateFresh({ tabId: activeTab });

    const askpass = await this.getAskpassPath();

    if (this.isAuthCacheValid(activeTab)) {
      if (askpass) {
        if (await this.probeSudoCached()) {
          return {
            ok: true,
            mechanism: this.lastMechanism || 'sudo',
            cached: true,
            remainingMs: this.authCacheRemainingMs(activeTab),
            scope: this.authCacheScope,
            tabId: activeTab,
            cacheMs: this.authCacheMs,
          };
        }
        // OS timestamp gone for this session
        if (this.authCacheScope === 'app-wide') this.authValidUntil = 0;
        else this.tabCaches.delete(activeTab);
      } else if (this.lastMechanism === 'pkexec') {
        return {
          ok: true,
          mechanism: 'pkexec',
          cached: true,
          remainingMs: this.authCacheRemainingMs(activeTab),
          scope: this.authCacheScope,
          tabId: activeTab,
          cacheMs: this.authCacheMs,
        };
      } else if (this.authCacheScope === 'app-wide') {
        this.authValidUntil = 0;
      } else {
        this.tabCaches.delete(activeTab);
      }
    }

    // Soft path: never sudo -k — only prompt when needed.
    if (askpass) {
      if (await this.probeSudoCached()) {
        this.markAuthSuccess('sudo', activeTab);
        return {
          ok: true,
          mechanism: 'sudo',
          cached: true,
          remainingMs: this.authCacheRemainingMs(activeTab),
          scope: this.authCacheScope,
          tabId: activeTab,
          cacheMs: this.authCacheMs,
        };
      }
      try {
        await this.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
        this.markAuthSuccess('sudo', activeTab);
        return {
          ok: true,
          mechanism: 'sudo',
          cached: false,
          scope: this.authCacheScope,
          tabId: activeTab,
          cacheMs: this.authCacheMs,
        };
      } catch (error) {
        if (this.authCacheScope === 'app-wide') this.authValidUntil = 0;
        else this.tabCaches.delete(activeTab);
        return { ok: false, mechanism: 'sudo', error: error?.message || String(error) };
      }
    }

    try {
      await this.execPkexec(['/usr/bin/true']);
      this.markAuthSuccess('pkexec', activeTab);
      return {
        ok: true,
        mechanism: 'pkexec',
        cached: false,
        scope: this.authCacheScope,
        tabId: activeTab,
        cacheMs: this.authCacheMs,
      };
    } catch (error) {
      if (this.authCacheScope === 'app-wide') this.authValidUntil = 0;
      else this.tabCaches.delete(activeTab);
      return { ok: false, mechanism: 'pkexec', error: error?.message || String(error) };
    }
  }

  /**
   * Force a fresh password (sudo -k). On success, starts/refreshes soft cache
   * for the active tab / app-wide scope.
   * @param {{ tabId?: string }} [options]
   */
  async authenticateFresh({ tabId } = {}) {
    if (tabId) this.setCurrentTab(tabId);
    const activeTab = this._tabKey(tabId);
    const askpass = await this.getAskpassPath();
    if (askpass) {
      try {
        await this.execSudo(['-k']);
        await this.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
        this.markAuthSuccess('sudo', activeTab);
        return {
          ok: true,
          mechanism: 'sudo',
          cached: false,
          scope: this.authCacheScope,
          tabId: activeTab,
          cacheMs: this.authCacheMs,
        };
      } catch (error) {
        if (this.authCacheScope === 'app-wide') this.authValidUntil = 0;
        else this.tabCaches.delete(activeTab);
        return { ok: false, mechanism: 'sudo', error: error?.message || String(error) };
      }
    }
    try {
      await this.execPkexec(['/usr/bin/true']);
      this.markAuthSuccess('pkexec', activeTab);
      return {
        ok: true,
        mechanism: 'pkexec',
        cached: false,
        scope: this.authCacheScope,
        tabId: activeTab,
        cacheMs: this.authCacheMs,
      };
    } catch (error) {
      if (this.authCacheScope === 'app-wide') this.authValidUntil = 0;
      else this.tabCaches.delete(activeTab);
      return { ok: false, mechanism: 'pkexec', error: error?.message || String(error) };
    }
  }

  /**
   * Run N force authentications (used to enable developer mode / raise cache risk).
   * @param {number} count
   * @param {{ tabId?: string }} [options]
   */
  async authenticateForceSteps(count = 1, options = {}) {
    const n = Math.max(1, Math.min(5, Number(count) || 1));
    let last = { ok: false, error: 'No authentication attempted' };
    for (let i = 0; i < n; i += 1) {
      last = await this.authenticateFresh(options);
      if (!last.ok) return { ...last, stepsCompleted: i, stepsRequired: n };
    }
    return { ...last, stepsCompleted: n, stepsRequired: n };
  }

  // Soft-authenticate for current tab/scope, then run privileged command.
  async runPrivileged(command, args, options = {}) {
    const check = validatePrivilegedInvocation(command, args);
    if (!check.ok) {
      return { success: false, stdout: '', stderr: check.error };
    }
    const preAuth = await this.authenticate({ tabId: options.tabId });
    if (!preAuth.ok) {
      return {
        success: false,
        stdout: '',
        stderr: preAuth.error || 'Authentication failed or was cancelled.',
      };
    }
    const askpass = await this.getAskpassPath();
    try {
      const { stdout, stderr } = askpass
        ? await this.execSudo([check.command, ...check.args])
        : await this.execPkexec([check.command, ...check.args]);
      return { success: true, stdout, stderr, auth: preAuth };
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
