// Sensitive auth shared types.
export type AuthCacheScope = 'per-tab' | 'app-wide';
export type AuthMechanism = 'sudo' | 'pkexec' | string;

export interface AuthPolicy {
  readonly cacheMs?: number;
  readonly scope?: AuthCacheScope;
  readonly tabId?: string;
}

export interface AuthResultOk {
  readonly ok: true;
  readonly mechanism: AuthMechanism;
  readonly cached?: boolean;
  readonly remainingMs?: number;
  readonly scope?: AuthCacheScope;
  readonly tabId?: string;
  readonly cacheMs?: number;
  readonly stepsCompleted?: number;
  readonly stepsRequired?: number;
}

export interface AuthResultFail {
  readonly ok: false;
  readonly mechanism?: AuthMechanism;
  readonly error?: string;
  readonly stepsCompleted?: number;
  readonly stepsRequired?: number;
}

export type AuthResult = AuthResultOk | AuthResultFail;

export interface PrivilegedRunResult {
  readonly success: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly auth?: AuthResult;
}

export interface SensitiveAuthSessionOptions {
  readonly authCacheMs?: number;
}
