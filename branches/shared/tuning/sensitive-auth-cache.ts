// Soft-auth cache helpers for SensitiveAuthSession.
import type { AuthCacheScope, AuthPolicy } from './sensitive-auth-types.js';

export const AUTH_CACHE_DEFAULT_MS = 15_000;
export const AUTH_CACHE_MAX_MS = 60_000;
export const AUTH_CACHE_MS = 15_000;

export interface TabCacheEntry {
  validUntil: number;
  mechanism: string | null;
}

export interface AuthCacheHost {
  authCacheMs: number;
  authCacheScope: AuthCacheScope;
  currentTabId: string;
  authValidUntil: number;
  tabCaches: Map<string, TabCacheEntry>;
  lastMechanism: string | null;
  privilegedOpTimestamps: number[];
}

export function tabKey(session: AuthCacheHost, tabId?: unknown): string {
  return (typeof tabId === 'string' && tabId.trim()) ? tabId.trim() : session.currentTabId || 'default';
}

export function isAuthCacheValid(session: AuthCacheHost, tabId?: unknown, now: number = Date.now()): boolean {
  if (session.authCacheScope === 'app-wide') return now < session.authValidUntil;
  const entry = session.tabCaches.get(tabKey(session, tabId));
  return Boolean(entry && now < entry.validUntil);
}

export function authCacheRemainingMs(session: AuthCacheHost, tabId?: unknown, now: number = Date.now()): number {
  if (session.authCacheScope === 'app-wide') return Math.max(0, session.authValidUntil - now);
  const entry = session.tabCaches.get(tabKey(session, tabId));
  return entry ? Math.max(0, entry.validUntil - now) : 0;
}

export function markAuthSuccess(
  session: AuthCacheHost,
  mechanism?: string | null,
  tabId?: unknown,
  now: number = Date.now(),
): void {
  const until = now + session.authCacheMs;
  session.lastMechanism = mechanism ?? session.lastMechanism;
  if (session.authCacheScope === 'app-wide') {
    session.authValidUntil = until;
    return;
  }
  session.tabCaches.set(tabKey(session, tabId), {
    validUntil: until,
    mechanism: session.lastMechanism,
  });
}

export function clearAuthCache(session: AuthCacheHost): void {
  session.authValidUntil = 0;
  session.tabCaches.clear();
}

export function resetSessionSafetyDefaults(session: AuthCacheHost): void {
  session.authCacheMs = AUTH_CACHE_DEFAULT_MS;
  session.authCacheScope = 'per-tab';
  clearAuthCache(session);
}

export function setAuthPolicy(session: AuthCacheHost, policy: AuthPolicy = {}): void {
  if (typeof policy.cacheMs === 'number' && Number.isFinite(policy.cacheMs) && policy.cacheMs > 0) {
    session.authCacheMs = Math.min(AUTH_CACHE_MAX_MS, Math.max(1_000, Math.floor(policy.cacheMs)));
  }
  if (policy.scope === 'app-wide' || policy.scope === 'per-tab') {
    if (policy.scope !== session.authCacheScope) clearAuthCache(session);
    session.authCacheScope = policy.scope;
  }
  if (typeof policy.tabId === 'string' && policy.tabId.trim()) {
    session.currentTabId = policy.tabId.trim();
  }
}

export function setCurrentTab(session: AuthCacheHost, tabId: unknown): void {
  if (typeof tabId === 'string' && tabId.trim()) session.currentTabId = tabId.trim();
}

const PRIVILEGED_RATE_LIMIT = 80;
const PRIVILEGED_RATE_WINDOW_MS = 10_000;

export function assertPrivilegedRateLimit(session: AuthCacheHost): void {
  const now = Date.now();
  session.privilegedOpTimestamps = session.privilegedOpTimestamps
    .filter(stamp => now - stamp < PRIVILEGED_RATE_WINDOW_MS);
  if (session.privilegedOpTimestamps.length >= PRIVILEGED_RATE_LIMIT) {
    const error = new Error('Too many privileged operations; slow down and retry') as Error & { code?: string };
    error.code = 'ERATELIMIT';
    throw error;
  }
  session.privilegedOpTimestamps.push(now);
}
