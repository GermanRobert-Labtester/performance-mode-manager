// Forces two distinct, fresh, graphical authentications, then runs the real
// privileged command reusing the second authentication's still-valid sudo
// credential cache. See docs/superpowers/specs/2026-07-15-sensitive-action-
// flow-and-kernel-params-design.md for why this needed no custom PolicyKit
// policy file: a graphical askpass helper (ksshaskpass) plus sudo's own
// timestamp cache is enough, with pkexec as a fallback when no askpass
// helper is installed.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import {
  normalizePrivilegedCommand,
  validatePrivilegedInvocation,
  ZRAM_COMPACT_SCRIPT,
  type PrivilegedValidationResult,
} from './privileged-invocation.js';
import { ALLOWED_PRIVILEGED_COMMANDS, PKEXEC_PATH } from './privileged-commands.js';
import {
  authOk,
  clearTabOrAppCache,
  completePkexecAuth,
  trySoftCachedAuth,
  authenticateWithSudoAskpass,
  executePrivileged,
} from './sensitive-auth-flow.js';
import type {
  AuthCacheScope,
  AuthMechanism,
  AuthPolicy,
  AuthResult,
  AuthResultFail,
  AuthResultOk,
  PrivilegedRunResult,
  SensitiveAuthSessionOptions,
} from './sensitive-auth-types.js';
import {
  AUTH_CACHE_DEFAULT_MS,
  AUTH_CACHE_MAX_MS,
  AUTH_CACHE_MS,
  type TabCacheEntry,
  assertPrivilegedRateLimit as assertRateLimitImpl,
  authCacheRemainingMs as authCacheRemainingMsImpl,
  clearAuthCache as clearAuthCacheImpl,
  isAuthCacheValid as isAuthCacheValidImpl,
  markAuthSuccess as markAuthSuccessImpl,
  resetSessionSafetyDefaults as resetSessionSafetyDefaultsImpl,
  setAuthPolicy as setAuthPolicyImpl,
  setCurrentTab as setCurrentTabImpl,
  tabKey,
} from './sensitive-auth-cache.js';

export type {
  AuthCacheScope,
  AuthMechanism,
  AuthPolicy,
  AuthResult,
  AuthResultFail,
  AuthResultOk,
  PrivilegedRunResult,
  SensitiveAuthSessionOptions,
} from './sensitive-auth-types.js';

export {
  AUTH_CACHE_DEFAULT_MS,
  AUTH_CACHE_MAX_MS,
  AUTH_CACHE_MS,
} from './sensitive-auth-cache.js';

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
  '/usr/bin/x11-ssh-askpass',
];

/** Re-export shared allowlist (CRIT-01 single source of truth). */
export { ALLOWED_PRIVILEGED_COMMANDS, PKEXEC_PATH };
export {
  normalizePrivilegedCommand,
  validatePrivilegedInvocation,
  ZRAM_COMPACT_SCRIPT,
  type PrivilegedValidationResult,
};

async function pathExists(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export class SensitiveAuthSession {
  /** undefined = not probed, null = none found */
  askpassPath: string | null | undefined;
  /** soft-cache window for medium-risk actions */
  authCacheMs: number;
  authCacheScope: AuthCacheScope;
  /** active GUI tab / TUI screen id for per-tab cache */
  currentTabId: string;
  /** App-wide soft cache expiry (epoch ms) */
  authValidUntil: number;
  tabCaches: Map<string, TabCacheEntry>;
  lastMechanism: string | null;
  /** Sliding window of privileged run timestamps (L-07). */
  privilegedOpTimestamps: number[];

  constructor({ authCacheMs = AUTH_CACHE_DEFAULT_MS }: SensitiveAuthSessionOptions = {}) {
    this.askpassPath = undefined;
    this.authCacheMs = Number.isFinite(authCacheMs) && authCacheMs > 0
      ? Math.floor(authCacheMs)
      : AUTH_CACHE_DEFAULT_MS;
    this.authCacheScope = 'per-tab';
    this.currentTabId = 'default';
    this.authValidUntil = 0;
    this.tabCaches = new Map();
    this.lastMechanism = null;
    this.privilegedOpTimestamps = [];
  }

  assertPrivilegedRateLimit(): void {
    assertRateLimitImpl(this);
  }

  async getAskpassPath(): Promise<string | null> {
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

  setAuthPolicy(policy: AuthPolicy = {}): void {
    setAuthPolicyImpl(this, policy);
  }

  setCurrentTab(tabId: unknown): void {
    setCurrentTabImpl(this, tabId);
  }

  _tabKey(tabId?: unknown): string {
    return tabKey(this, tabId);
  }

  isAuthCacheValid(tabId?: unknown, now: number = Date.now()): boolean {
    return isAuthCacheValidImpl(this, tabId, now);
  }

  authCacheRemainingMs(tabId?: unknown, now: number = Date.now()): number {
    return authCacheRemainingMsImpl(this, tabId, now);
  }

  markAuthSuccess(mechanism?: string | null, tabId?: unknown, now: number = Date.now()): void {
    markAuthSuccessImpl(this, mechanism, tabId, now);
  }

  clearAuthCache(): void {
    clearAuthCacheImpl(this);
  }

  resetSessionSafetyDefaults(): void {
    resetSessionSafetyDefaultsImpl(this);
  }

  async execSudo(args: readonly string[], env?: Record<string, string>): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync('sudo', args, {
      ...NO_TIMEOUT,
      ...(env ? { env: { ...process.env, ...env } } : {}),
    });
  }

  async execPkexec(args: readonly string[]): Promise<{ stdout: string; stderr: string }> {
    try {
      return await execFileAsync(PKEXEC_PATH, args, NO_TIMEOUT);
    } catch (error: unknown) {
      const code = error && typeof error === 'object' && 'code' in error
        ? (error as { code?: string }).code
        : undefined;
      if (code === 'ENOENT') return execFileAsync('pkexec', args, NO_TIMEOUT);
      throw error;
    }
  }

  async probeSudoCached(): Promise<boolean> {
    try {
      await this.execSudo(['-n', '-v']);
      return true;
    } catch {
      return false;
    }
  }

  async authenticate({ force = false, tabId }: { force?: boolean; tabId?: string } = {}): Promise<AuthResult> {
    if (tabId) this.setCurrentTab(tabId);
    const activeTab = this._tabKey(tabId);

    if (force) return this.authenticateFresh({ tabId: activeTab });

    const askpass = await this.getAskpassPath();
    const cached = await trySoftCachedAuth(this, activeTab, askpass);
    if (cached) return cached;

    if (askpass) return authenticateWithSudoAskpass(this, activeTab, askpass);
    return completePkexecAuth(this, activeTab);
  }

  async authenticateFresh({ tabId }: { tabId?: string } = {}): Promise<AuthResult> {
    if (tabId) this.setCurrentTab(tabId);
    const activeTab = this._tabKey(tabId);
    const askpass = await this.getAskpassPath();
    if (askpass) {
      try {
        await this.execSudo(['-k']);
        await this.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
        this.markAuthSuccess('sudo', activeTab);
        return authOk({ session: this, mechanism: 'sudo', activeTab, cached: false });
      } catch (error: unknown) {
        clearTabOrAppCache(this, activeTab);
        return { ok: false, mechanism: 'sudo', error: error instanceof Error ? error.message : String(error) };
      }
    }
    return completePkexecAuth(this, activeTab);
  }

  async authenticateForceSteps(count: number = 1, options: { tabId?: string } = {}): Promise<AuthResult> {
    const n = Math.max(1, Math.min(5, Number(count) || 1));
    let last: AuthResult = { ok: false, error: 'No authentication attempted' };
    for (let i = 0; i < n; i += 1) {
      last = await this.authenticateFresh(options);
      if (!last.ok) return { ...last, stepsCompleted: i, stepsRequired: n };
    }
    return { ...last, stepsCompleted: n, stepsRequired: n };
  }

  async runPrivileged(command: unknown, args: readonly unknown[] = [], options: { tabId?: string } = {}): Promise<PrivilegedRunResult> {
    const check = validatePrivilegedInvocation(command, args);
    if (check.ok !== true) {
      return { success: false, stdout: '', stderr: check.error };
    }
    try {
      this.assertPrivilegedRateLimit();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Rate limited';
      return { success: false, stdout: '', stderr: message };
    }
    const preAuth = await this.authenticate({ tabId: options.tabId });
    if (preAuth.ok !== true) {
      return {
        success: false,
        stdout: '',
        stderr: preAuth.error || 'Authentication failed or was cancelled.',
      };
    }
    return executePrivileged(this, check.command, check.args, preAuth);
  }
}

export const sensitiveAuth = new SensitiveAuthSession();
