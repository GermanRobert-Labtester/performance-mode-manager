// Monitor root data-* attribute sync.
import { t } from './i18n.js';
import { getStyle, isAccentOverridden } from './gui-monitor-parse.js';
import type { MonitorSettings } from './gui-monitor-parse.js';

export type MonitorAttrsHost = {
  settings: MonitorSettings;
  root: HTMLElement | null;
};

export function applyMonitorAttributes(host: MonitorAttrsHost): void {
    const root = host.root;
    if (!root) return;

    root.setAttribute('data-monitor-style', host.settings.style);
    root.setAttribute('data-monitor-layout', host.settings.layout);
    root.setAttribute('data-legend', host.settings.legend);
    root.setAttribute('data-monitor-bold', String(host.settings.bold));
    root.setAttribute('data-monitor-underline', String(host.settings.underline));

    root.querySelectorAll<HTMLButtonElement>('[data-legend-option]').forEach(btn => {
      const active = btn.dataset.legendOption === host.settings.legend;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    root.querySelectorAll<HTMLButtonElement>('[data-monitor-toggle]').forEach(btn => {
      const key = btn.dataset.monitorToggle;
      const active = key === 'bold' || key === 'underline' ? host.settings[key] : false;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    // Tell the user when a style's signature color has stood down, otherwise
    // picking "Matrix Rain" on the Paper theme just looks broken.
    const note = document.getElementById('monitor-accent-note');
    if (note) {
      const themeKey = document.body.getAttribute('data-theme') ?? '';
      const overridden = isAccentOverridden(getStyle(host.settings.style), themeKey);
      note.textContent = overridden ? t('usingThemeAccent') : '';
    }
  }

