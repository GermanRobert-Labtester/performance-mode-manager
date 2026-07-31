// Notification center dialog HTML + preference wiring helpers.
import { t } from './i18n.js';
import { ICONS, TYPE_KEYS } from './notifications-parse.js';
import type { NotificationItem, NotificationPreferences } from './notifications-parse.js';

export function buildNotificationCenterHtml(
  preferences: NotificationPreferences,
  history: readonly NotificationItem[],
  escape: (value: string) => string,
): string {
  const maxOptions = [1, 2, 3, 4, 5].map(value =>
    `<option value="${value}" ${value === preferences.maxVisible ? 'selected' : ''}>${value}</option>`).join('');
  const durationOptions = [3000, 5500, 8000, 10000].map(value =>
    `<option value="${value}" ${value === preferences.duration ? 'selected' : ''}>${t('seconds', { count: value / 1000 })}</option>`).join('');
  const historyHtml = history.length ? history.map(item => `
          <li class="notification-history-item notification-${item.type}">
            <span class="sr-only">${t(TYPE_KEYS[item.type])}: </span>
            <span aria-hidden="true">${ICONS[item.type]}</span>
            <div><p>${escape(item.message)}${item.count > 1 ? ` (${item.count})` : ''}</p><time datetime="${new Date(item.timestamp).toISOString()}">${new Date(item.timestamp).toLocaleString()}</time></div>
          </li>`).join('') : `<li class="custom-empty">${t('noNotifications')}</li>`;
  return `
      <section class="notification-center" role="dialog" aria-modal="true" aria-labelledby="notification-center-title" tabindex="-1">
        <header class="notification-center-header">
          <h2 id="notification-center-title">${t('notificationCenter')}</h2>
          <button type="button" class="service-detail-close" data-notification-close aria-label="${t('close')}">×</button>
        </header>
        <div class="notification-preferences">
          <label><input type="checkbox" data-dnd ${preferences.doNotDisturb ? 'checked' : ''}> ${t('doNotDisturb')}</label>
          <label>${t('visibleNotifications')} <select data-max-visible>
            ${maxOptions}
          </select></label>
          <label>${t('notificationDuration')} <select data-duration>
            ${durationOptions}
          </select></label>
          <button type="button" class="confirm-btn" data-clear-history>${t('clearHistory')}</button>
        </div>
        <ol class="notification-history">${historyHtml}</ol>
      </section>`;
}

export interface NotificationCenterHost {
  preferences: {
    doNotDisturb: boolean;
    maxVisible: 1 | 2 | 3 | 4 | 5;
    duration: 3000 | 5500 | 8000 | 10000;
  };
  queue: unknown[];
  visible: readonly { id: number }[];
  history: NotificationItem[];
  dialog: HTMLElement | null;
  button: HTMLElement | null;
  releaseFocus: (() => void) | null | undefined;
  dismiss(id: number): void;
  save(): void;
  drain(): void;
  updateButton(): void;
}

export function wireNotificationCenter(
  overlay: HTMLElement,
  host: NotificationCenterHost,
  trapFocus: (dialog: HTMLElement, close: () => void, opener: Element | null) => () => void,
  opener: Element | null,
): void {
  const close = () => {
    host.releaseFocus?.();
    overlay.remove();
    host.dialog = null;
    host.updateButton();
  };
  overlay.querySelector('[data-notification-close]')?.addEventListener('click', close);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  wireDnd(overlay, host);
  wireMaxVisible(overlay, host);
  wireDuration(overlay, host);
  overlay.querySelector('[data-clear-history]')?.addEventListener('click', () => {
    host.history = [];
    host.save();
    close();
  });
  document.body.appendChild(overlay);
  host.dialog = overlay;
  host.button?.setAttribute('aria-expanded', 'true');
  const dialog = overlay.querySelector<HTMLElement>('.notification-center');
  if (dialog) host.releaseFocus = trapFocus(dialog, close, opener);
  overlay.querySelector<HTMLElement>('[data-notification-close]')?.focus();
}

function wireDnd(overlay: HTMLElement, host: NotificationCenterHost): void {
  overlay.querySelector<HTMLInputElement>('[data-dnd]')?.addEventListener('change', event => {
    if (!(event.currentTarget instanceof HTMLInputElement)) return;
    host.preferences.doNotDisturb = event.currentTarget.checked;
    if (host.preferences.doNotDisturb) {
      host.queue = [];
      [...host.visible].forEach(item => host.dismiss(item.id));
    }
    host.save();
  });
}

function wireMaxVisible(overlay: HTMLElement, host: NotificationCenterHost): void {
  overlay.querySelector<HTMLSelectElement>('[data-max-visible]')?.addEventListener('change', event => {
    if (!(event.currentTarget instanceof HTMLSelectElement)) return;
    const value = Number(event.currentTarget.value);
    const low = value === 1 || value === 2 || value === 3;
    const high = value === 4 || value === 5;
    if (!low && !high) return;
    host.preferences.maxVisible = value as 1 | 2 | 3 | 4 | 5;
    host.save();
    while (host.visible.length > host.preferences.maxVisible) {
      const last = host.visible.at(-1);
      if (!last) break;
      host.dismiss(last.id);
    }
    host.drain();
  });
}

function wireDuration(overlay: HTMLElement, host: NotificationCenterHost): void {
  overlay.querySelector<HTMLSelectElement>('[data-duration]')?.addEventListener('change', event => {
    if (!(event.currentTarget instanceof HTMLSelectElement)) return;
    const value = Number(event.currentTarget.value);
    const short = value === 3000 || value === 5500;
    const long = value === 8000 || value === 10000;
    if (!short && !long) return;
    host.preferences.duration = value as 3000 | 5500 | 8000 | 10000;
    host.save();
  });
}
