import {
  loadDeveloperSettings,
  saveDeveloperSettings,
  buildDeveloperSettingsView,
  createSessionAuthPolicy,
  getSudoCachePreset,
  authStepsToRaiseCache,
} from '../../shared/qol/developer-settings.js';
import {
  asAuthContextTabId,
  asDeveloperModePayload,
  asDeveloperSettingsPartial,
  asSudoCachePolicyPayload,
} from '../../shared/ipc-validators/developerSettings.js';
import type { MainProcessDependencies } from '../main.js';
import {
  applyPolicyToAuth,
  getSessionPolicy,
  setSessionPolicy,
} from './developerSettingsSession.js';

type Deps = MainProcessDependencies;
type SensitiveAuth = Deps['sensitiveAuth'];

export async function handleGetDeveloperSettings(deps: Deps) {
  const { safeIpc, logWarn, sanitizeErrorMessage } = deps;
  return safeIpc(async () => {
    try {
      const persisted = await loadDeveloperSettings();
      return buildDeveloperSettingsView(persisted, getSessionPolicy());
    } catch (error) {
      logWarn('IPC getDeveloperSettings failed:', sanitizeErrorMessage(error));
      return buildDeveloperSettingsView(
        { developerModeEnabled: false, updatedAt: null },
        createSessionAuthPolicy(),
      );
    }
  });
}

async function enableDeveloperMode(
  sensitiveAuth: SensitiveAuth,
  tabId: string,
): Promise<{ success: false; error: string; [key: string]: unknown } | null> {
  // Two distinct password authentications required to unlock developer mode.
  // `!== true` rather than `=== false`: both narrow to the failure member
  // (this file is also compiled without strictNullChecks, where plain
  // `!auth.ok` does not), but only this form denies a result that is
  // neither — a privilege gate must fail closed.
  const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId });
  if (auth.ok === true) return null;
  return {
    success: false,
    error: auth.error || 'Two password checks are required to enable developer settings.',
    ...buildDeveloperSettingsView(await loadDeveloperSettings(), getSessionPolicy()),
  };
}

async function persistDeveloperMode(sensitiveAuth: SensitiveAuth, enable: boolean) {
  const persisted = await saveDeveloperSettings({ developerModeEnabled: enable });
  if (!enable) {
    // Leaving developer mode snaps sudo policy back to maximum safety.
    setSessionPolicy(createSessionAuthPolicy());
    applyPolicyToAuth(sensitiveAuth);
    sensitiveAuth.clearAuthCache();
  }
  return {
    success: true,
    ...buildDeveloperSettingsView(persisted, getSessionPolicy()),
  };
}

export async function handleSetDeveloperMode(deps: Deps, payload: unknown) {
  const { safeIpc, logWarn, sanitizeErrorMessage, sensitiveAuth } = deps;
  return safeIpc(async () => {
    try {
      const safe = asDeveloperModePayload(payload);
      if (!safe) return { success: false, error: 'Invalid developer mode payload' };
      const enable = safe.enabled === true;
      if (enable) {
        const denied = await enableDeveloperMode(sensitiveAuth, safe.tabId || 'settings');
        if (denied) return denied;
      }
      return await persistDeveloperMode(sensitiveAuth, enable);
    } catch (error) {
      logWarn('IPC setDeveloperMode failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  });
}

async function authorizeAppWideScope(
  sensitiveAuth: SensitiveAuth,
  tabId: string,
  persisted: Awaited<ReturnType<typeof loadDeveloperSettings>>,
): Promise<{ success: false; error: string; [key: string]: unknown } | null> {
  const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId });
  if (auth.ok === true) return null;
  return {
    success: false,
    error: auth.error || 'Two password checks are required for application-wide sudo cache.',
    ...buildDeveloperSettingsView(persisted, getSessionPolicy()),
  };
}

async function authorizeCacheRaise(
  sensitiveAuth: SensitiveAuth,
  tabId: string,
  steps: number,
  presetId: string,
  persisted: Awaited<ReturnType<typeof loadDeveloperSettings>>,
): Promise<{ success: false; error: string; [key: string]: unknown } | null> {
  const auth = await sensitiveAuth.authenticateForceSteps(steps, { tabId });
  if (auth.ok === true) return null;
  return {
    success: false,
    error: auth.error || `${steps} password check(s) required to raise sudo cache duration.`,
    ...buildDeveloperSettingsView(persisted, getSessionPolicy()),
    caution: getSudoCachePreset(presetId).note,
  };
}

type PersistedSettings = Awaited<ReturnType<typeof loadDeveloperSettings>>;
type PolicyDenial = { success: false; error: string; [key: string]: unknown };

async function validateSudoCacheChange(
  sensitiveAuth: SensitiveAuth,
  safe: NonNullable<ReturnType<typeof asSudoCachePolicyPayload>>,
  persisted: PersistedSettings,
): Promise<PolicyDenial | { presetId: string; scope: import('../../shared/qol/developer-settings.js').SudoCacheScope }> {
  const sessionPolicy = getSessionPolicy();
  if (!persisted.developerModeEnabled) {
    return {
      success: false,
      error: 'Enable developer settings first to adjust sudo cache policy.',
      ...buildDeveloperSettingsView(persisted, sessionPolicy),
    };
  }

  const nextPresetId = safe.presetId ?? sessionPolicy.sudoCachePresetId;
  const nextScope = safe.scope ?? sessionPolicy.sudoCacheScope;
  const tabId = safe.tabId || 'settings';

  // App-wide requires two force auths when turning ON.
  if (nextScope === 'app-wide' && sessionPolicy.sudoCacheScope !== 'app-wide') {
    const denied = await authorizeAppWideScope(sensitiveAuth, tabId, persisted);
    if (denied) return denied;
  }

  // Clamp high durations out of app-wide mode.
  const preset = getSudoCachePreset(nextPresetId);
  if (nextScope === 'app-wide' && !preset.appWideAllowed) {
    return {
      success: false,
      error: '45s and 1 minute caches cannot be used application-wide. Choose 15s or 30s, or stay per-tab.',
      ...buildDeveloperSettingsView(persisted, sessionPolicy),
    };
  }

  // Raising duration into high/extreme risk requires force auth steps.
  const steps = authStepsToRaiseCache(sessionPolicy.sudoCachePresetId, preset.id);
  if (steps > 0) {
    const denied = await authorizeCacheRaise(sensitiveAuth, tabId, steps, preset.id, persisted);
    if (denied) return denied;
  }

  return { presetId: preset.id, scope: nextScope };
}

function isPolicyDenial(value: unknown): value is PolicyDenial {
  return typeof value === 'object' && value !== null && Reflect.get(value, 'success') === false;
}

async function applySudoCachePolicy(deps: Deps, payload: unknown): Promise<unknown> {
  const { logWarn, sanitizeErrorMessage, sensitiveAuth } = deps;
  try {
    const safe = asSudoCachePolicyPayload(payload ?? {});
    if (!safe) return { success: false, error: 'Invalid sudo cache policy payload' };

    const persisted = await loadDeveloperSettings();
    const validated = await validateSudoCacheChange(sensitiveAuth, safe, persisted);
    if (isPolicyDenial(validated)) return validated;

    setSessionPolicy({
      sudoCachePresetId: validated.presetId,
      sudoCacheScope: validated.scope,
    });
    applyPolicyToAuth(sensitiveAuth);
    // New policy invalidates prior soft caches for safety.
    sensitiveAuth.clearAuthCache();

    return {
      success: true,
      ...buildDeveloperSettingsView(persisted, getSessionPolicy()),
    };
  } catch (error) {
    logWarn('IPC setSudoCachePolicy failed:', sanitizeErrorMessage(error));
    return { success: false, error: sanitizeErrorMessage(error) };
  }
}

export async function handleSetSudoCachePolicy(deps: Deps, payload: unknown) {
  return deps.safeIpc(async () => applySudoCachePolicy(deps, payload));
}

export async function handleSetAuthContextTab(deps: Deps, tabId: unknown) {
  const { safeIpc, sanitizeErrorMessage, sensitiveAuth } = deps;
  return safeIpc(async () => {
    try {
      const safe = asAuthContextTabId(tabId);
      if (safe) sensitiveAuth.setCurrentTab(safe);
      return { success: true, tabId: sensitiveAuth.currentTabId };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  });
}

// Legacy simple setter still used by checkbox — maps to setDeveloperMode
export async function handleSetDeveloperSettings(deps: Deps, partial: unknown) {
  const { safeIpc, sanitizeErrorMessage, sensitiveAuth } = deps;
  return safeIpc(async () => {
    const safe = asDeveloperSettingsPartial(partial);
    if (!safe) return { success: false, error: 'Invalid developer settings payload' };
    const enable = safe.developerModeEnabled === true;
    try {
      if (enable) {
        const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
        if (auth.ok !== true) {
          return {
            success: false,
            error: auth.error || 'Two password checks are required to enable developer settings.',
          };
        }
      }
      return await persistDeveloperMode(sensitiveAuth, enable);
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  });
}
