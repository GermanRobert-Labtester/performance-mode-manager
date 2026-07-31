// Monitor controls HTML + binding helpers for MonitorView.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { warn as logWarn } from './log.js';
import {
  MONITOR_FIELDS,
  MONITOR_LAYOUTS,
  MONITOR_STYLES,
  STYLE_IDS,
  asFieldId,
  asLayoutId,
  asLegend,
  shouldAnimateMonitor,
} from './gui-monitor-parse.js';
import type { MonitorSettings } from './gui-monitor-parse.js';

export type MonitorControlsHost = {
  settings: MonitorSettings;
  root: HTMLElement | null;
  pointerActive: boolean;
  pendingRender: boolean;
  throttledRender: () => void;
  save(): void;
  applyAttributes(): void;
  render(): void;
  refresh(): Promise<void> | void;
  onCardHover(event: Event): void;
};

export function renderMonitorControls(host: MonitorControlsHost): void {
  const styleOptions = MONITOR_STYLES.map(style =>
    `<option value="${style.id}">${escapeHtml(style.name)}</option>`).join('');
  const layoutOptions = MONITOR_LAYOUTS.map(layout =>
    `<option value="${layout.id}" title="${escapeHtml(layout.description)}">${escapeHtml(layout.name)}</option>`).join('');
  const fieldToggles = MONITOR_FIELDS.map(field => `
      <label class="custom-checkbox">
        <input type="checkbox" data-monitor-field="${field.id}"> ${escapeHtml(field.label)}
      </label>`).join('');

  const controls = document.getElementById('monitor-controls');
  if (controls) {
    controls.innerHTML = `
        <div class="monitor-control">
          <label for="monitor-style">${t('style')}</label>
          <select id="monitor-style" class="monitor-select">${styleOptions}</select>
          <small class="monitor-accent-note" id="monitor-accent-note"></small>
        </div>
        <div class="monitor-control">
          <label for="monitor-layout">${t('layout')}</label>
          <select id="monitor-layout" class="monitor-select">${layoutOptions}</select>
        </div>
        <div class="monitor-control">
          <span>${t('keyLegend')}</span>
          <div class="seg">
            <button type="button" class="seg-btn" data-legend-option="top" aria-pressed="false">${t('top')}</button>
            <button type="button" class="seg-btn" data-legend-option="side" aria-pressed="false">${t('side')}</button>
          </div>
        </div>
        <div class="monitor-control">
          <span>${t('text')}</span>
          <div class="seg">
            <button type="button" class="seg-btn" data-monitor-toggle="bold" title="Bold headings" aria-pressed="false">${t('bold')}</button>
            <button type="button" class="seg-btn" data-monitor-toggle="underline" title="Underline headings" aria-pressed="false">${t('underline')}</button>
          </div>
        </div>
      `;
  }

  const legend = document.getElementById('monitor-settings');
  if (legend) legend.innerHTML = fieldToggles;
}

export function bindFieldToggles(host: MonitorControlsHost, signal: AbortSignal): void {
  host.root?.querySelectorAll<HTMLInputElement>('[data-monitor-field]').forEach(box => {
    try {
      const id = asFieldId(box.dataset.monitorField);
      if (!id) return;
      box.checked = host.settings.fields[id];
      box.addEventListener('change', () => {
        try {
          host.settings.fields[id] = box.checked;
          host.save();
          host.refresh()?.catch?.(error => logWarn('Monitor refresh after field toggle failed:', error));
        } catch (error) {
          logWarn('Monitor field toggle failed:', error);
        }
      }, { signal });
    } catch (error) {
      logWarn('Monitor field bind failed:', error);
    }
  });
}

export function bindStyleAndLayout(host: MonitorControlsHost, signal: AbortSignal): void {
  const style = document.getElementById('monitor-style');
  if (style instanceof HTMLSelectElement) {
    style.value = host.settings.style;
    style.addEventListener('change', () => {
      if (!STYLE_IDS.includes(style.value)) return;
      host.settings.style = style.value;
      host.save();
      host.applyAttributes();
      host.render();
    }, { signal });
  }
  const layout = document.getElementById('monitor-layout');
  if (layout instanceof HTMLSelectElement) {
    layout.value = host.settings.layout;
    layout.addEventListener('change', () => {
      const resolved = asLayoutId(layout.value);
      if (!resolved) return;
      host.settings.layout = resolved;
      host.settings.focusIndex = 0;
      host.save();
      host.applyAttributes();
      host.render();
    }, { signal });
  }
}

export function bindLegendAndText(host: MonitorControlsHost, signal: AbortSignal): void {
  host.root?.querySelectorAll<HTMLElement>('[data-legend-option]').forEach(button => {
    const legend = asLegend(button.dataset.legendOption);
    if (!legend) return;
    button.setAttribute('aria-pressed', String(host.settings.legend === legend));
    button.addEventListener('click', () => {
      host.settings.legend = legend;
      host.save();
      host.applyAttributes();
      host.root?.querySelectorAll<HTMLElement>('[data-legend-option]').forEach(peer => {
        peer.setAttribute('aria-pressed', String(asLegend(peer.dataset.legendOption) === legend));
      });
    }, { signal });
  });
  host.root?.querySelectorAll<HTMLElement>('[data-monitor-toggle]').forEach(button => {
    const key = button.dataset.monitorToggle;
    if (key !== 'bold' && key !== 'underline') return;
    button.setAttribute('aria-pressed', String(host.settings[key]));
    button.addEventListener('click', () => {
      host.settings[key] = !host.settings[key];
      host.save();
      host.applyAttributes();
      button.setAttribute('aria-pressed', String(host.settings[key]));
    }, { signal });
  });
}

export function bindPointerAndHover(host: MonitorControlsHost, signal: AbortSignal): void {
  const monitorRoot = host.root;
  const content = document.getElementById('monitor-content');
  const releasePointer = (): void => {
    const finish = (): void => {
      host.pointerActive = false;
      if (host.pendingRender) {
        host.pendingRender = false;
        host.throttledRender();
      }
    };
    if (shouldAnimateMonitor()) {
      requestAnimationFrame(() => {
        requestAnimationFrame(finish);
      });
    } else {
      finish();
    }
  };
  monitorRoot?.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
      host.pointerActive = true;
    }
  }, { signal });
  monitorRoot?.addEventListener('pointerup', releasePointer, { signal });
  monitorRoot?.addEventListener('pointercancel', releasePointer, { signal });
  content?.addEventListener('mouseenter', (event) => host.onCardHover(event), { signal, capture: true });
}
