// Bind developer-mode UI controls (toggle, slider, app-wide scope).
import { asRecord, textValue } from '../renderer-contracts.js';
import { themedConfirm } from '../gui-dom.js';
import { sanitizeErrorMessage } from '../../shared/safe-error.js';
import type { DeveloperSettingsHost, SudoPreset } from './gui-developer-settings.js';

interface DevSettingsEls {
  box: HTMLInputElement | null;
  panel: HTMLElement | null;
  slider: HTMLInputElement | null;
  appWide: HTMLInputElement | null;
  label: HTMLElement | null;
  note: HTMLElement | null;
}

function collectEls(): DevSettingsEls {
  return {
    box: document.getElementById('developer-mode-enabled') as HTMLInputElement | null,
    panel: document.getElementById('sudo-cache-policy-panel'),
    slider: document.getElementById('sudo-cache-slider') as HTMLInputElement | null,
    appWide: document.getElementById('sudo-cache-appwide') as HTMLInputElement | null,
    label: document.getElementById('sudo-cache-active-label'),
    note: document.getElementById('sudo-cache-danger-note'),
  };
}

function activePreset(host: DeveloperSettingsHost): SudoPreset | undefined {
  const idx = Math.max(0, host._sudoPresets.findIndex((p) => p.id === host.sudoCachePresetId));
  return host._sudoPresets[idx] || host._sudoPresets[0];
}

function syncUi(host: DeveloperSettingsHost, els: DevSettingsEls): void {
  if (els.box) els.box.checked = host.developerModeEnabled;
  if (els.panel) els.panel.hidden = !host.developerModeEnabled;
  const idx = Math.max(0, host._sudoPresets.findIndex((p) => p.id === host.sudoCachePresetId));
  const preset = host._sudoPresets[idx] || host._sudoPresets[0];
  if (els.slider) {
    els.slider.value = String(idx);
    els.slider.disabled = !host.developerModeEnabled;
  }
  if (els.appWide) {
    els.appWide.checked = host.sudoCacheScope === 'app-wide';
    els.appWide.disabled = !host.developerModeEnabled;
  }
  if (els.label && preset) {
    els.label.textContent = preset.label;
    els.label.className = `sudo-cache-active-label auth-cache-${preset.color || 'yellow'}`;
  }
  if (els.note) {
    els.note.textContent = preset?.note || '';
    els.note.hidden = !preset?.note || preset.color === 'yellow';
  }
  document.querySelectorAll('.sudo-cache-labels span').forEach((el, i) => {
    const p = host._sudoPresets[i];
    const blocked = host.sudoCacheScope === 'app-wide' && p && p.disabled;
    el.classList.toggle('sudo-cache-disabled', Boolean(blocked));
  });
}

async function onDeveloperToggle(
  host: DeveloperSettingsHost,
  els: DevSettingsEls,
  sync: () => void,
): Promise<void> {
  const box = els.box;
  if (!box) return;
  const enabled = box.checked === true;
  if (enabled) {
    const ok = await themedConfirm(
      'Enable developer settings?\n\n'
      + 'USE WITH CAUTION. This unlocks high-risk features.\n'
      + 'You will be asked for your password TWICE.\n'
      + 'You use these features at your own risk.',
      { title: 'Developer settings', confirmLabel: 'Enable', danger: true },
    );
    if (!ok) {
      box.checked = false;
      return;
    }
  }
  try {
    host.showNotification(enabled
      ? 'Authenticate twice to enable developer settings…'
      : 'Disabling developer settings…', 'info');
    const response = await host.api.setDeveloperMode({ enabled, tabId: 'settings' });
    const res = asRecord(response);
    if (res?.success !== true && enabled) {
      box.checked = false;
      host.showNotification(textValue(res?.error, 2000) ?? 'Developer settings not enabled (password checks required).', 'error');
      return;
    }
    host.applyDeveloperSettingsSnapshot(response);
    sync();
    host.applyDeveloperModeUi();
    host.showNotification(
      host.developerModeEnabled
        ? 'Developer settings enabled — high-risk features unlocked.'
        : 'Developer settings disabled — high-risk features locked. Sudo cache reset to 15s / per-tab.',
      host.developerModeEnabled ? 'warning' : 'info',
    );
  } catch (error) {
    box.checked = host.developerModeEnabled;
    host.showNotification(sanitizeErrorMessage(error) || 'Could not save developer settings', 'error');
  }
}

async function onSliderChange(
  host: DeveloperSettingsHost,
  els: DevSettingsEls,
  sync: () => void,
): Promise<void> {
  if (!host.developerModeEnabled || !els.slider) return;
  const idx = Number(els.slider.value) || 0;
  const preset = host._sudoPresets[idx] || host._sudoPresets[0];
  if (host.sudoCacheScope === 'app-wide' && (preset.id === '45s' || preset.id === '60s')) {
    host.showNotification('45s and 1 minute caches cannot be used application-wide.', 'warning');
    sync();
    return;
  }
  if (preset.id === '45s' || preset.id === '60s') {
    const warn = preset.id === '60s'
      ? 'EXTREMELY DANGEROUS: cache password for 1 full minute?\nYou will need extra password confirmation(s). Prefer 15s for security.'
      : 'HIGH RISK: cache password for 45 seconds?\nA password confirmation is required. Prefer 15s for security.';
    if (!await themedConfirm(warn, { title: 'Sudo cache risk', confirmLabel: 'Continue', danger: true })) {
      sync();
      return;
    }
  }
  try {
    const response = await host.api.setSudoCachePolicy({
      presetId: preset.id,
      scope: host.sudoCacheScope,
      tabId: 'settings',
    });
    const res = asRecord(response);
    if (res?.success !== true) {
      host.showNotification(textValue(res?.error, 2000) ?? 'Could not change sudo cache duration', 'error');
      sync();
      return;
    }
    host.applyDeveloperSettingsSnapshot(response);
    sync();
    host.showNotification(`Sudo password cache set to ${preset.label}`, preset.color === 'red' ? 'warning' : 'info');
  } catch (error) {
    host.showNotification(sanitizeErrorMessage(error) || 'Sudo cache policy failed', 'error');
    sync();
  }
}

async function onAppWideChange(
  host: DeveloperSettingsHost,
  els: DevSettingsEls,
  sync: () => void,
): Promise<void> {
  if (!host.developerModeEnabled || !els.appWide) return;
  const enable = els.appWide.checked === true;
  if (enable) {
    const ok = await themedConfirm(
      'Enable application-wide sudo cache?\n\n'
      + 'Password reuse will apply across tabs (not just the current tab).\n'
      + 'Only 15s and 30s are allowed application-wide.\n'
      + 'You will be asked for your password TWICE.',
      { title: 'Application-wide sudo cache', confirmLabel: 'Enable', danger: true },
    );
    if (!ok) {
      els.appWide.checked = false;
      return;
    }
  }
  try {
    let presetId = host.sudoCachePresetId;
    if (enable && (presetId === '45s' || presetId === '60s')) presetId = '15s';
    const response = await host.api.setSudoCachePolicy({
      presetId,
      scope: enable ? 'app-wide' : 'per-tab',
      tabId: 'settings',
    });
    const res = asRecord(response);
    if (res?.success !== true) {
      els.appWide.checked = host.sudoCacheScope === 'app-wide';
      host.showNotification(textValue(res?.error, 2000) ?? 'Could not change cache scope', 'error');
      return;
    }
    host.applyDeveloperSettingsSnapshot(response);
    sync();
    host.showNotification(
      enable ? 'Application-wide sudo cache enabled (15s/30s only).' : 'Per-tab sudo cache restored (safer).',
      enable ? 'warning' : 'info',
    );
  } catch (error) {
    els.appWide.checked = host.sudoCacheScope === 'app-wide';
    host.showNotification(sanitizeErrorMessage(error) || 'Scope change failed', 'error');
  }
}

export function bindDeveloperSettingsControls(host: DeveloperSettingsHost): void {
  const { signal } = host.listeners || {};
  const els = collectEls();
  const sync = () => syncUi(host, els);
  sync();
  els.box?.addEventListener('change', () => { void onDeveloperToggle(host, els, sync); }, { signal });
  els.slider?.addEventListener('change', () => { void onSliderChange(host, els, sync); }, { signal });
  els.appWide?.addEventListener('change', () => { void onAppWideChange(host, els, sync); }, { signal });
}
