import {
  createSessionAuthPolicy,
  getSudoCachePreset,
} from '../../shared/qol/developer-settings.js';
import type { MainProcessDependencies } from '../main.js';

type SensitiveAuth = MainProcessDependencies['sensitiveAuth'];

/** Process-lifetime session policy (never written to disk). */
let sessionPolicy = createSessionAuthPolicy();

export function getSessionPolicy() {
  return { ...sessionPolicy };
}

export function setSessionPolicy(next: typeof sessionPolicy): void {
  sessionPolicy = next;
}

export function applyPolicyToAuth(sensitiveAuth: SensitiveAuth): void {
  if (!sensitiveAuth?.setAuthPolicy) return;
  const preset = getSudoCachePreset(sessionPolicy.sudoCachePresetId);
  sensitiveAuth.setAuthPolicy({
    cacheMs: preset.ms,
    scope: sessionPolicy.sudoCacheScope,
  });
}

export function getSessionAuthPolicy() {
  return getSessionPolicy();
}

export function resetSessionAuthPolicy(sensitiveAuth: SensitiveAuth) {
  sessionPolicy = createSessionAuthPolicy();
  sensitiveAuth?.resetSessionSafetyDefaults?.();
  applyPolicyToAuth(sensitiveAuth);
  return getSessionPolicy();
}

/** Mutable reference exported for tests that read session state. */
export { sessionPolicy };
