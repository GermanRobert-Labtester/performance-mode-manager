// applySettingsChoice handlers extracted for complexity.
import {
  saveDeveloperSettings,
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
  getSudoCachePreset,
  authStepsToRaiseCache,
  createSessionAuthPolicy,
} from '../../shared/qol/developer-settings.js';
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import { failureText } from './result-text.js';
import { applySimpleChoice, type SettingsResult } from './settings-simple.js';

export type { SettingsResult };

async function toggleDeveloper(host): Promise<SettingsResult> {
  const next = !(host.developerModeEnabled === true);
  if (next) {
    console.log(`
${host.theme.danger}${host.theme.bold}${DEVELOPER_CAUTION.summary}${host.theme.reset}`);
    console.log(`${host.theme.warning}${DEVELOPER_CAUTION.detail}${host.theme.reset}`);
    console.log(`${host.theme.dim}Two separate password authentications are required.${host.theme.reset}
`);
    const conf = (await host.ask(`${host.theme.warning}Type YES to enable developer settings: ${host.theme.reset}`)).trim();
    if (conf !== 'YES') return { changed: false, message: 'Developer settings left disabled' };
    const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
    if (!auth.ok) return { blocked: failureText(auth, 'Two password checks required') };
  }
  await saveDeveloperSettings({ developerModeEnabled: next });
  host.developerModeEnabled = next;
  host._developerSettingsLoaded = true;
  if (!next) {
    host._sessionAuthPolicy = createSessionAuthPolicy();
    sensitiveAuth.resetSessionSafetyDefaults();
  }
  return {
    changed: true,
    message: next
      ? 'Developer settings ENABLED — high-risk features unlocked (your own risk)'
      : 'Developer settings disabled — sudo cache reset to 15s / per-tab',
  };
}

async function cycleSudoCache(host): Promise<SettingsResult> {
  if (!host.developerModeEnabled) return { blocked: 'Enable developer settings first' };
  const order = ['15s', '30s', '45s', '60s'];
  const cur = host._sessionAuthPolicy?.sudoCachePresetId || '15s';
  const idx = order.indexOf(cur);
  const nextId = order[(idx + 1) % order.length];
  if (host._sessionAuthPolicy?.sudoCacheScope === 'app-wide' && (nextId === '45s' || nextId === '60s')) {
    return { blocked: '45s and 1m cannot be used application-wide — switch to per-tab first' };
  }
  const preset = getSudoCachePreset(nextId);
  if (preset.dangerLevel >= 2) {
    console.log(`\n${host.theme.danger}${preset.note}${host.theme.reset}\n`);
    const conf = (await host.ask(`${host.theme.warning}Type YES to set cache to ${preset.label}: ${host.theme.reset}`)).trim();
    if (conf !== 'YES') return { changed: false };
  }
  const steps = authStepsToRaiseCache(cur, nextId);
  if (steps > 0) {
    const auth = await sensitiveAuth.authenticateForceSteps(steps, { tabId: 'settings' });
    if (!auth.ok) return { blocked: failureText(auth, 'Password checks required') };
  }
  host._sessionAuthPolicy.sudoCachePresetId = nextId;
  sensitiveAuth.setAuthPolicy({ cacheMs: preset.ms, scope: host._sessionAuthPolicy.sudoCacheScope });
  sensitiveAuth.clearAuthCache();
  return { changed: true, message: `Sudo cache: ${preset.label} (${preset.color})` };
}

async function toggleAppWide(host): Promise<SettingsResult> {
  if (!host.developerModeEnabled) return { blocked: 'Enable developer settings first' };
  const enable = host._sessionAuthPolicy?.sudoCacheScope !== 'app-wide';
  if (enable) {
    console.log(`\n${host.theme.warning}${APP_WIDE_CAUTION.detail}${host.theme.reset}\n`);
    const conf = (await host.ask(`${host.theme.warning}Type YES for app-wide cache (2 passwords): ${host.theme.reset}`)).trim();
    if (conf !== 'YES') return { changed: false };
    const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
    if (!auth.ok) return { blocked: failureText(auth, 'Two passwords required') };
    if (['45s', '60s'].includes(host._sessionAuthPolicy.sudoCachePresetId)) {
      host._sessionAuthPolicy.sudoCachePresetId = '15s';
    }
    host._sessionAuthPolicy.sudoCacheScope = 'app-wide';
  } else {
    host._sessionAuthPolicy.sudoCacheScope = 'per-tab';
  }
  const preset = getSudoCachePreset(host._sessionAuthPolicy.sudoCachePresetId);
  sensitiveAuth.setAuthPolicy({
    cacheMs: preset.ms,
    scope: host._sessionAuthPolicy.sudoCacheScope,
  });
  sensitiveAuth.clearAuthCache();
  return {
    changed: true,
    message: enable
      ? 'App-wide sudo cache ON (15s/30s only)'
      : 'Per-tab sudo cache restored (safer default)',
  };
}

const ASYNC_CHOICES: Record<string, (host) => Promise<SettingsResult>> = {
  d: toggleDeveloper,
  c: cycleSudoCache,
  w: toggleAppWide,
  e: (host) => host.exportConfiguration(),
  m: (host) => host.importConfiguration(),
  '0': (host) => host.resetSettingsToDefaults(),
};

export async function applySettingsChoiceImpl(host, choice: string): Promise<SettingsResult> {
  if (choice === '1') {
    await host.showThemeSettings();
    return { changed: false };
  }
  const simple = applySimpleChoice(host, choice);
  if (simple) return simple;
  const asyncHandler = ASYNC_CHOICES[choice];
  if (asyncHandler) return asyncHandler(host);
  return null;
}
