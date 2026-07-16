// @ts-nocheck
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isDeveloperFeature,
  isDeveloperFeatureAllowed,
  DEVELOPER_CAUTION,
  loadDeveloperSettings,
  createSessionAuthPolicy,
  getSudoCachePreset,
  authStepsToRaiseCache,
  listSudoCachePresets,
  buildDeveloperSettingsView,
  DEFAULT_SUDO_CACHE_PRESET_ID,
} from '../branches/shared/qol/developer-settings.js';

test('developer feature ids are recognized', () => {
  assert.equal(isDeveloperFeature('linux-v7'), true);
  assert.equal(isDeveloperFeature('nav.linuxV7'), true);
  assert.equal(isDeveloperFeature('services'), false);
  assert.equal(isDeveloperFeatureAllowed({ developerModeEnabled: false }, 'nav.linuxV7'), false);
  assert.equal(isDeveloperFeatureAllowed({ developerModeEnabled: true }, 'nav.linuxV7'), true);
});

test('caution copy is present', () => {
  assert.match(DEVELOPER_CAUTION.summary, /caution/i);
  assert.match(DEVELOPER_CAUTION.detail, /own risk/i);
});

test('session policy defaults to 15s per-tab', () => {
  const s = createSessionAuthPolicy();
  assert.equal(s.sudoCachePresetId, '15s');
  assert.equal(s.sudoCacheScope, 'per-tab');
  assert.equal(getSudoCachePreset('15s').color, 'yellow');
  assert.equal(getSudoCachePreset('30s').color, 'orange');
  assert.equal(getSudoCachePreset('45s').color, 'red');
  assert.equal(getSudoCachePreset('60s').color, 'red');
});

test('app-wide grays out 45s and 1m presets', () => {
  const presets = listSudoCachePresets({ appWide: true });
  assert.equal(presets.find((p) => p.id === '15s').disabled, false);
  assert.equal(presets.find((p) => p.id === '30s').disabled, false);
  assert.equal(presets.find((p) => p.id === '45s').disabled, true);
  assert.equal(presets.find((p) => p.id === '60s').disabled, true);
});

test('authStepsToRaiseCache for high risk durations', () => {
  assert.equal(authStepsToRaiseCache('15s', '30s'), 0);
  assert.equal(authStepsToRaiseCache('15s', '45s'), 1);
  assert.equal(authStepsToRaiseCache('15s', '60s'), 2);
  assert.equal(authStepsToRaiseCache('45s', '60s'), 1);
  assert.equal(authStepsToRaiseCache('60s', '15s'), 0);
});

test('buildDeveloperSettingsView merges session policy', () => {
  const view = buildDeveloperSettingsView(
    { developerModeEnabled: true },
    { sudoCachePresetId: '30s', sudoCacheScope: 'per-tab' },
  );
  assert.equal(view.developerModeEnabled, true);
  assert.equal(view.sudoCachePresetId, '30s');
  assert.equal(view.sudoCacheMs, 30_000);
  assert.equal(DEFAULT_SUDO_CACHE_PRESET_ID, '15s');
});

test('loadDeveloperSettings returns defaults when file missing', async () => {
  const snap = await loadDeveloperSettings();
  assert.equal(typeof snap.developerModeEnabled, 'boolean');
});
