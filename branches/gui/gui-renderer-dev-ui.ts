// Developer-mode UI + settings sub-tabs extracted from gui-renderer.
import { forEachSafe } from '../shared/safe-iter.js';

export interface DevUiHost {
  developerModeEnabled: boolean;
  listeners: AbortController;
  switchTab(tab: string, btn: HTMLElement | null): void;
}

export function applyDeveloperModeUi(host: DevUiHost): void {
  const unlocked = host.developerModeEnabled === true;
  const lockedTabs = new Set([
    'kernel-params', 'advanced', 'linux-deep', 'linux-v4', 'linux-v5', 'linux-v6', 'linux-v7',
    'codex', 'automation',
  ]);
  document.querySelectorAll<HTMLElement>('.tab-btn[data-tab]').forEach((btn) => {
    const tab = btn.dataset.tab;
    if (!tab || !lockedTabs.has(tab)) {
      btn.hidden = false;
      btn.removeAttribute('data-dev-locked');
      return;
    }
    if (unlocked) {
      btn.hidden = false;
      btn.removeAttribute('data-dev-locked');
      return;
    }
    btn.hidden = true;
    btn.setAttribute('data-dev-locked', 'true');
    if (btn.classList.contains('active') || btn.getAttribute('aria-selected') === 'true') {
      const settingsBtn = document.querySelector<HTMLElement>('.tab-btn[data-tab="settings"]');
      if (settingsBtn) host.switchTab('settings', settingsBtn);
    }
  });
}

export function setupSettingsSubTabs(host: DevUiHost): void {
  const { signal } = host.listeners;
  const nav = document.getElementById('settings-subnav');
  if (!nav) return;
  document.getElementById('settings-open-safety-tab')?.addEventListener('click', () => {
    host.switchTab('safety', document.querySelector('.tab-btn[data-tab="safety"]'));
  }, { signal });

  nav.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest<HTMLElement>('[data-settings-tab]');
    if (!btn) return;
    const panelId = btn.dataset.settingsTab;
    if (panelId === 'safety-link') {
      host.switchTab('safety', document.querySelector<HTMLElement>('.tab-btn[data-tab="safety"]'));
      return;
    }
    forEachSafe(nav.querySelectorAll<HTMLElement>('[data-settings-tab]'), b => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    }, { label: 'settings-subnav' });
    forEachSafe(document.querySelectorAll<HTMLElement>('[data-settings-panel]'), panel => {
      const active = panel.id === `settings-panel-${panelId}`;
      panel.hidden = !active;
      panel.classList.toggle('active', active);
    }, { label: 'settings-panels' });
  }, { signal });
}
