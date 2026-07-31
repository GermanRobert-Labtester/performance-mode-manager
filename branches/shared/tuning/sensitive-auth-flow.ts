// Auth flow helpers extracted from SensitiveAuthSession (complexity split).
import type {
  AuthCacheScope,
  AuthMechanism,
  AuthResult,
  AuthResultOk,
  PrivilegedRunResult,
} from './sensitive-auth-types.js';
import type { SensitiveAuthSession } from './sensitive-auth.js';

type AuthOkArgs = {
  session: SensitiveAuthSession;
  mechanism: AuthMechanism;
  activeTab: string;
  cached: boolean;
  remainingMs?: number;
  cacheMs?: number;
};

export function authOk({
  session,
  mechanism,
  activeTab,
  cached,
  remainingMs,
  cacheMs,
}: AuthOkArgs): AuthResultOk {
  return {
    ok: true,
    mechanism,
    cached,
    remainingMs,
    scope: session.authCacheScope,
    tabId: activeTab,
    cacheMs: cacheMs ?? session.authCacheMs,
  };
}

export function clearTabOrAppCache(session: SensitiveAuthSession, activeTab: string): void {
  if (session.authCacheScope === 'app-wide') session.authValidUntil = 0;
  else session.tabCaches.delete(activeTab);
}

export async function completePkexecAuth(
  session: SensitiveAuthSession,
  activeTab: string,
): Promise<AuthResult> {
  try {
    await session.execPkexec(['/usr/bin/true']);
    session.markAuthSuccess('pkexec', activeTab);
    return authOk({ session, mechanism: 'pkexec', activeTab, cached: false });
  } catch (error: unknown) {
    clearTabOrAppCache(session, activeTab);
    return { ok: false, mechanism: 'pkexec', error: error instanceof Error ? error.message : String(error) };
  }
}

export async function trySoftCachedAuth(
  session: SensitiveAuthSession,
  activeTab: string,
  askpass: string | null,
): Promise<AuthResult | null> {
  if (!session.isAuthCacheValid(activeTab)) return null;

  if (askpass) {
    if (await session.probeSudoCached()) {
      return authOk({
        session,
        mechanism: session.lastMechanism || 'sudo',
        activeTab,
        cached: true,
        remainingMs: session.authCacheRemainingMs(activeTab),
      });
    }
    clearTabOrAppCache(session, activeTab);
    return null;
  }

  if (session.lastMechanism === 'pkexec') {
    return authOk({ session, mechanism: 'pkexec', activeTab, cached: false, remainingMs: 0, cacheMs: 0 });
  }
  clearTabOrAppCache(session, activeTab);
  return null;
}

export async function authenticateWithSudoAskpass(
  session: SensitiveAuthSession,
  activeTab: string,
  askpass: string,
): Promise<AuthResult> {
  if (await session.probeSudoCached()) {
    session.markAuthSuccess('sudo', activeTab);
    return authOk({
      session,
      mechanism: 'sudo',
      activeTab,
      cached: true,
      remainingMs: session.authCacheRemainingMs(activeTab),
    });
  }
  try {
    await session.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
    session.markAuthSuccess('sudo', activeTab);
    return authOk({ session, mechanism: 'sudo', activeTab, cached: false });
  } catch (error: unknown) {
    clearTabOrAppCache(session, activeTab);
    return { ok: false, mechanism: 'sudo', error: error instanceof Error ? error.message : String(error) };
  }
}

export async function executePrivileged(
  session: SensitiveAuthSession,
  command: string,
  args: string[],
  preAuth: AuthResult,
): Promise<PrivilegedRunResult> {
  const askpass = await session.getAskpassPath();
  try {
    let stdout: string;
    let stderr: string;
    if (askpass) {
      try {
        ({ stdout, stderr } = await session.execSudo(['-n', command, ...args]));
      } catch {
        ({ stdout, stderr } = await session.execSudo(
          ['-A', command, ...args],
          { SUDO_ASKPASS: askpass },
        ));
      }
    } else {
      ({ stdout, stderr } = await session.execPkexec([command, ...args]));
    }
    return { success: true, stdout, stderr, auth: preAuth };
  } catch (error: unknown) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    return {
      success: false,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? err.message ?? String(error),
    };
  }
}
