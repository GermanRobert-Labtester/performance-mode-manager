import { buildNotificationCenterHtml, wireNotificationCenter } from './notifications-center.js';
import { t } from './i18n.js';
import { trapFocus } from './a11y.js';
import { storageParse, storageSetJson } from './storage.js';
import { warn as logWarn } from './log.js';

import {
  HISTORY_KEY,
  ICONS,
  MAX_HISTORY,
  STORAGE_KEY,
  TYPE_KEYS,
  isDndApi,
  isNotificationType,
  load,
  loadPreferences,
  parseActions,
  parseHistory,
} from './notifications-parse.js';
import type {
  NotificationItem,
  NotificationOptions,
  NotificationPreferences,
  NotificationType,
} from './notifications-parse.js';

export type {
  NotificationType,
  NotificationOptions,
} from './notifications-parse.js';

export class NotificationManager {
  preferences: NotificationPreferences;
  history: NotificationItem[];
  visible: NotificationItem[] = [];
  queue: NotificationItem[] = [];
  nextId: number;
  releaseFocus: (() => void) | null = null;
  lifecycle: AbortController | null = null;
  region: HTMLDivElement | null = null;
  button: HTMLElement | null = null;
  dialog: HTMLDivElement | null = null;
  destroyed = false;

  constructor() {
    this.preferences = loadPreferences();
    this.history = parseHistory(load(HISTORY_KEY, []));
    this.nextId = this.history.reduce((maximum, item) => Math.max(maximum, item.id), 0);
  }

  mount(): void {
    this.lifecycle = new AbortController();
    const { signal } = this.lifecycle;

    this.region = document.createElement('div');
    this.region.className = 'notification-region';
    // Live region so polite toasts and assertive alerts both reach AT users.
    this.region.setAttribute('role', 'region');
    this.region.setAttribute('aria-label', t('notificationCenter'));
    this.region.setAttribute('aria-live', 'polite');
    this.region.setAttribute('aria-relevant', 'additions text');
    this.region.setAttribute('aria-atomic', 'false');
    document.body.appendChild(this.region);

    this.button = document.getElementById('notification-center-toggle');
    this.button?.addEventListener('click', () => this.openCenter(), { signal });
    this.updateButton();
    document.addEventListener('languagechange', () => this.updateButton(), { signal });
  }

  save(): void {
    const prefsOk = storageSetJson(STORAGE_KEY, this.preferences);
    let historyOk = storageSetJson(HISTORY_KEY, this.history);
    // If history write hits quota, drop older entries and retry once.
    if (!historyOk && this.history.length > 10) {
      this.history = this.history.slice(0, Math.max(10, Math.floor(this.history.length / 2)));
      historyOk = storageSetJson(HISTORY_KEY, this.history);
    }
    if (!prefsOk || !historyOk) {
      logWarn('Notification preferences/history could not be fully persisted (storage quota or unavailable).');
    }
    // Desktop notifications are posted from main, which cannot read this
    // preference out of localStorage. Pushed from save() rather than from the
    // checkbox handler so every path that changes it stays in step — main holds
    // a cache of this value, not a second copy of the decision.
    // globalThis.window, not window: optional chaining guards the property, not
    // the identifier, so a bare `window.api?.` still throws where there is no
    // window at all — which is how this module is unit-tested.
    const api: unknown = typeof window === 'undefined' ? null : Reflect.get(window, 'api');
    if (isDndApi(api)) {
      api.setDoNotDisturb(this.preferences.doNotDisturb)
        .catch((error: unknown) => logWarn('Could not sync do-not-disturb to desktop notifications:', error));
    }
  }

  notify(message: unknown, type: unknown = 'info', options: NotificationOptions = {}): number {
    const safeType: NotificationType = isNotificationType(type) ? type : 'info';
    const item: NotificationItem = {
      id: ++this.nextId,
      message: String(message),
      type: safeType,
      timestamp: Date.now(),
      groupKey: options.groupKey ?? `${safeType}:${String(message)}`,
      actions: parseActions(options.actions),
      persistent: Boolean(options.persistent),
      count: 1,
    };
    const duplicate = this.history.find(entry => entry.groupKey === item.groupKey && Date.now() - entry.timestamp < 5000);
    if (duplicate) {
      duplicate.count = (duplicate.count ?? 1) + 1;
      duplicate.timestamp = item.timestamp;
      duplicate.message = item.message;
      duplicate.actions = item.actions;
      duplicate.persistent = item.persistent;
      this.updateVisibleGroup(duplicate);
      const alreadyQueued = this.queue.some(entry => entry.groupKey === duplicate.groupKey);
      const alreadyVisible = this.visible.some(entry => entry.groupKey === duplicate.groupKey);
      if (!this.preferences.doNotDisturb && !alreadyQueued && !alreadyVisible) this.queue.push(duplicate);
    } else {
      this.history.unshift(item);
      this.history = this.history.slice(0, MAX_HISTORY);
      // DND suppresses every transient toast; events remain available in the
      // history center, including errors, so no information is lost.
      if (!this.preferences.doNotDisturb) this.queue.push(item);
    }
    this.save();
    this.updateButton();
    this.drain();
    return item.id;
  }

  drain(): void {
    while (this.visible.length < this.preferences.maxVisible && this.queue.length) {
      const item = this.queue.shift();
      if (!item) break;
      if (!this.visible.some(entry => entry.groupKey === item.groupKey)) this.show(item);
    }
  }

  show(item: NotificationItem): void {
    const element = document.createElement('article');
    element.className = `notification notification-${item.type}`;
    element.dataset.notificationId = String(item.id);
    element.dataset.groupKey = item.groupKey;
    // Errors and warnings interrupt; success/info stay polite status updates.
    // role=alert maps to assertive live regions for reliable SR announcement.
    const assertive = item.type === 'error' || item.type === 'warning';
    element.setAttribute('role', assertive ? 'alert' : 'status');
    element.setAttribute('aria-live', assertive ? 'assertive' : 'polite');
    element.setAttribute('aria-atomic', 'true');
    this.renderToast(element, item);
    this.region?.appendChild(element);
    item.element = element;
    this.visible.push(item);
    this.scheduleDismiss(item);
  }

  clearItemTimer(item: NotificationItem | null | undefined): void {
    if (item?.timer != null) {
      clearTimeout(item.timer);
      item.timer = null;
    }
  }

  scheduleDismiss(item: NotificationItem): void {
    this.clearItemTimer(item);
    if (item.persistent || this.destroyed) return;
    const timeout = Math.min(10000, Math.max(3000, this.preferences.duration, item.message.length * 50));
    item.timer = setTimeout(() => {
      item.timer = null;
      if (!this.destroyed) this.dismiss(item.id);
    }, timeout);
  }

  renderToast(element: HTMLElement, item: NotificationItem): void {
    element.replaceChildren();
    const type = document.createElement('span');
    type.className = 'sr-only';
    type.textContent = `${t(TYPE_KEYS[item.type])}: `;
    const icon = document.createElement('span');
    icon.className = 'notification-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = ICONS[item.type];
    const text = document.createElement('p');
    text.className = 'notification-message';
    text.textContent = item.count > 1 ? `${item.message} (${item.count})` : item.message;
    element.append(type, icon, text);
    for (const action of item.actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'notification-action';
      button.textContent = action.label;
      button.addEventListener('click', () => {
        action.onClick?.();
        this.dismiss(item.id);
      });
      element.appendChild(button);
    }
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'notification-dismiss';
    dismiss.setAttribute('aria-label', t('dismissNotification'));
    dismiss.textContent = '×';
    dismiss.addEventListener('click', () => this.dismiss(item.id));
    element.appendChild(dismiss);
  }

  updateVisibleGroup(historyItem: NotificationItem): void {
    const visible = this.visible.find(item => item.groupKey === historyItem.groupKey);
    if (!visible) return;
    visible.count = historyItem.count;
    if (visible.element) this.renderToast(visible.element, visible);
    this.scheduleDismiss(visible);
  }

  dismiss(id: number): void {
    if (this.destroyed) return;
    const index = this.visible.findIndex(item => item.id === id);
    if (index < 0) return;
    const [item] = this.visible.splice(index, 1);
    if (!item) return;
    this.clearItemTimer(item);
    item.element?.remove();
    item.element = null;
    this.drain();
  }

  resolveGroup(groupKey: string): void {
    for (const item of this.queue) {
      if (item.groupKey === groupKey) this.clearItemTimer(item);
    }
    this.queue = this.queue.filter(item => item.groupKey !== groupKey);
    const visible = this.visible.find(item => item.groupKey === groupKey);
    if (visible) this.dismiss(visible.id);
  }

  destroy(): void {
    this.destroyed = true;
    this.lifecycle?.abort();
    this.lifecycle = null;
    for (const item of this.visible) {
      this.clearItemTimer(item);
      item.element?.remove();
      item.element = null;
    }
    for (const item of this.queue) this.clearItemTimer(item);
    this.visible = [];
    this.queue = [];
    this.releaseFocus?.();
    this.releaseFocus = null;
    this.dialog?.remove();
    this.dialog = null;
    this.region?.remove();
    this.region = null;
  }

  updateButton(): void {
    if (!this.button) return;
    const count = this.history.length;
    this.button.setAttribute('aria-label', `${t('notificationCenter')} (${count})`);
    this.button.setAttribute('aria-expanded', String(Boolean(this.dialog)));
    this.button.textContent = count ? `🔔 ${count}` : '🔔';
  }

  openCenter(): void {
    if (this.dialog) return;
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay notification-center-overlay';
    overlay.innerHTML = buildNotificationCenterHtml(this.preferences, this.history, (v) => this.escape(v));
    wireNotificationCenter(overlay, this, trapFocus, opener instanceof Element ? opener : null);
  }


  escape(value: unknown): string {
    const element = document.createElement('div');
    element.textContent = value == null ? '' : String(value);
    return element.innerHTML;
  }
}
