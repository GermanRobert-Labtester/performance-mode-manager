import {
  loadDeveloperSettings,
  saveDeveloperSettings,
  buildDeveloperSettingsView,
  createSessionAuthPolicy,
  getSudoCachePreset,
  authStepsToRaiseCache,
  DEFAULT_SUDO_CACHE_PRESET_ID,
  DEFAULT_SUDO_CACHE_SCOPE,
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
} from '../../shared/qol/developer-settings.js';

/** Process-lifetime session policy (never written to disk). */
let sessionPolicy = createSessionAuthPolicy();

function applyPolicyToAuth(sensitiveAuth) {
  if (!sensitiveAuth?.setAuthPolicy) return;
  const preset = getSudoCachePreset(sessionPolicy.sudoCachePresetId);
  sensitiveAuth.setAuthPolicy({
    cacheMs: preset.ms,
    scope: sessionPolicy.sudoCacheScope,
  });
}

export function getSessionAuthPolicy() {
  return { ...sessionPolicy };
}

export function resetSessionAuthPolicy(sensitiveAuth) {
  sessionPolicy = createSessionAuthPolicy();
  sensitiveAuth?.resetSessionSafetyDefaults?.();
  applyPolicyToAuth(sensitiveAuth);
  return getSessionAuthPolicy();
}

export default function register(ipcMain, deps) {
  const { safeIpc, logWarn, sanitizeErrorMessage, sensitiveAuth } = deps;

  // Maximum safety on every main-process start.
  resetSessionAuthPolicy(sensitiveAuth);

  ipcMain.handle('getDeveloperSettings', async () => safeIpc(async () => {
    try {
      const persisted = await loadDeveloperSettings();
      return buildDeveloperSettingsView(persisted, sessionPolicy);
    } catch (error) {
      logWarn('IPC getDeveloperSettings failed:', sanitizeErrorMessage(error));
      return buildDeveloperSettingsView(
        { developerModeEnabled: false },
        createSessionAuthPolicy(),
      );
    }
  }));

  ipcMain.handle('setDeveloperMode', async (_event, payload) => safeIpc(async () => {
    try {
      const enable = payload?.enabled === true;
      if (enable) {
        // Two distinct password authentications required to unlock developer mode.
        const auth = await sensitiveAuth.authenticateForceSteps(2, {
          tabId: payload?.tabId || 'settings',
        });
        if (!auth.ok) {
          return {
            success: false,
            error: auth.error || 'Two password checks are required to enable developer settings.',
            ...buildDeveloperSettingsView(await loadDeveloperSettings(), sessionPolicy),
          };
        }
      }
      const persisted = await saveDeveloperSettings({ developerModeEnabled: enable });
      if (!enable) {
        // Leaving developer mode snaps sudo policy back to maximum safety.
        sessionPolicy = createSessionAuthPolicy();
        applyPolicyToAuth(sensitiveAuth);
        sensitiveAuth.clearAuthCache();
      }
      return {
        success: true,
        ...buildDeveloperSettingsView(persisted, sessionPolicy),
      };
    } catch (error) {
      logWarn('IPC setDeveloperMode failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('setSudoCachePolicy', async (_event, payload) => safeIpc(async () => {
    try {
      const persisted = await loadDeveloperSettings();
      if (!persisted.developerModeEnabled) {
        return {
          success: false,
          error: 'Enable developer settings first to adjust sudo cache policy.',
          ...buildDeveloperSettingsView(persisted, sessionPolicy),
        };
      }

      const nextPresetId = typeof payload?.presetId === 'string'
        ? payload.presetId
        : sessionPolicy.sudoCachePresetId;
      let nextScope = payload?.scope === 'app-wide' ? 'app-wide' : (
        payload?.scope === 'per-tab' ? 'per-tab' : sessionPolicy.sudoCacheScope
      );

      // App-wide requires two force auths when turning ON.
      if (nextScope === 'app-wide' && sessionPolicy.sudoCacheScope !== 'app-wide') {
        const auth = await sensitiveAuth.authenticateForceSteps(2, {
          tabId: payload?.tabId || 'settings',
        });
        if (!auth.ok) {
          return {
            success: false,
            error: auth.error || 'Two password checks are required for application-wide sudo cache.',
            ...buildDeveloperSettingsView(persisted, sessionPolicy),
          };
        }
      }

      // Clamp high durations out of app-wide mode.
      let preset = getSudoCachePreset(nextPresetId);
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
        const auth = await sensitiveAuth.authenticateForceSteps(steps, {
          tabId: payload?.tabId || 'settings',
        });
        if (!auth.ok) {
          return {
            success: false,
            error: auth.error || `${steps} password check(s) required to raise sudo cache duration.`,
            caution: getSudoCachePreset(preset.id).note,
            ...buildDeveloperSettingsView(persisted, sessionPolicy),
          };
        }
      }

      sessionPolicy = {
        sudoCachePresetId: preset.id,
        sudoCacheScope: nextScope,
      };
      applyPolicyToAuth(sensitiveAuth);
      // New policy invalidates prior soft caches for safety.
      sensitiveAuth.clearAuthCache();

      return {
        success: true,
        ...buildDeveloperSettingsView(persisted, sessionPolicy),
      };
    } catch (error) {
      logWarn('IPC setSudoCachePolicy failed:', sanitizeErrorMessage(error));
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));

  ipcMain.handle('setAuthContextTab', async (_event, tabId) => safeIpc(async () => {
    try {
      if (typeof tabId === 'string' && tabId.trim()) {
        sensitiveAuth.setCurrentTab(tabId.trim());
      }
      return { success: true, tabId: sensitiveAuth.currentTabId };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));

  // Legacy simple setter still used by checkbox — maps to setDeveloperMode
  ipcMain.handle('setDeveloperSettings', async (_event, partial) => safeIpc(async () => {
    const enable = partial?.developerModeEnabled === true;
    // Reuse setDeveloperMode logic via internal call pattern
    try {
      if (enable) {
        const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
        if (!auth.ok) {
          return {
            success: false,
            error: auth.error || 'Two password checks are required to enable developer settings.',
          };
        }
      }
      const persisted = await saveDeveloperSettings({ developerModeEnabled: enable });
      if (!enable) {
        sessionPolicy = createSessionAuthPolicy();
        applyPolicyToAuth(sensitiveAuth);
        sensitiveAuth.clearAuthCache();
      }
      return { success: true, ...buildDeveloperSettingsView(persisted, sessionPolicy) };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }));
}

export {
  sessionPolicy,
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
  DEFAULT_SUDO_CACHE_PRESET_ID,
  DEFAULT_SUDO_CACHE_SCOPE,
};
