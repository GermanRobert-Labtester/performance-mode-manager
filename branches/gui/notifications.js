import { t } from './i18n.js';
import { trapFocus } from './a11y.js';
import { storageParse, storageSetJson } from './storage.js';
import { warn as logWarn } from './log.js';

const STORAGE_KEY = 'notificationPreferences';
const HISTORY_KEY = 'notificationHistory';
const MAX_HISTORY = 100;
const DEFAULTS = { doNotDisturb: false, maxVisible: 3, duration: 5500 };
const ICONS = { success: '✓', error: '!', warning: '⚠', info: 'i' };
const TYPE_KEYS = { success: 'notificationSuccess', error: 'notificationError', warning: 'notificationWarning', info: 'notificationInfo' };

function load(key, fallback) {
  return storageParse(key, fallback);
}

function loadPreferences() {
  const saved = load(STORAGE_KEY, {});
  return {
    doNotDisturb: typeof saved.doNotDisturb === 'boolean' ? saved.doNotDisturb : DEFAULTS.doNotDisturb,
    maxVisible: [1, 2, 3, 4, 5].includes(saved.maxVisible) ? saved.maxVisible : DEFAULTS.maxVisible,
    duration: [3000, 5500, 8000, 10000].includes(saved.duration) ? saved.duration : DEFAULTS.duration
  };
}

export class NotificationManager {
  constructor() {
    this.preferences = loadPreferences();
    const history = load(HISTORY_KEY, []);
    this.history = Array.isArray(history) ? history.filter(item => item && typeof item.message === 'string').slice(0, MAX_HISTORY) : [];
    this.visible = [];
    this.queue = [];
    this.nextId = 0;
    this.releaseFocus = null;
  }

  mount() {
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

  save() {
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
    globalThis.window?.api?.setDoNotDisturb?.(this.preferences.doNotDisturb)
      ?.catch(error => logWarn('Could not sync do-not-disturb to desktop notifications:', error));
  }

  notify(message, type = 'info', options = {}) {
    const item = {
      id: ++this.nextId,
      message: String(message),
      type: ICONS[type] ? type : 'info',
      timestamp: Date.now(),
      groupKey: options.groupKey ?? `${type}:${message}`,
      actions: options.actions ?? [],
      persistent: Boolean(options.persistent)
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
      item.count = 1;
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

  drain() {
    while (this.visible.length < this.preferences.maxVisible && this.queue.length) {
      const item = this.queue.shift();
      if (!this.visible.some(entry => entry.groupKey === item.groupKey)) this.show(item);
    }
  }

  show(item) {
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

  clearItemTimer(item) {
    if (item?.timer != null) {
      clearTimeout(item.timer);
      item.timer = null;
    }
  }

  scheduleDismiss(item) {
    this.clearItemTimer(item);
    if (item.persistent || this.destroyed) return;
    const timeout = Math.min(10000, Math.max(3000, this.preferences.duration, item.message.length * 50));
    item.timer = setTimeout(() => {
      item.timer = null;
      if (!this.destroyed) this.dismiss(item.id);
    }, timeout);
  }

  renderToast(element, item) {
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

  updateVisibleGroup(historyItem) {
    const visible = this.visible.find(item => item.groupKey === historyItem.groupKey);
    if (!visible) return;
    visible.count = historyItem.count;
    this.renderToast(visible.element, visible);
    this.scheduleDismiss(visible);
  }

  dismiss(id) {
    if (this.destroyed) return;
    const index = this.visible.findIndex(item => item.id === id);
    if (index < 0) return;
    const [item] = this.visible.splice(index, 1);
    this.clearItemTimer(item);
    item.element?.remove();
    item.element = null;
    this.drain();
  }

  resolveGroup(groupKey) {
    for (const item of this.queue) {
      if (item.groupKey === groupKey) this.clearItemTimer(item);
    }
    this.queue = this.queue.filter(item => item.groupKey !== groupKey);
    const visible = this.visible.find(item => item.groupKey === groupKey);
    if (visible) this.dismiss(visible.id);
  }

  destroy() {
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

  updateButton() {
    if (!this.button) return;
    const count = this.history.length;
    this.button.setAttribute('aria-label', `${t('notificationCenter')} (${count})`);
    this.button.setAttribute('aria-expanded', String(Boolean(this.dialog)));
    this.button.textContent = count ? `🔔 ${count}` : '🔔';
  }

  openCenter() {
    if (this.dialog) return;
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay notification-center-overlay';
    overlay.innerHTML = `
      <section class="notification-center" role="dialog" aria-modal="true" aria-labelledby="notification-center-title" tabindex="-1">
        <header class="notification-center-header">
          <h2 id="notification-center-title">${t('notificationCenter')}</h2>
          <button type="button" class="service-detail-close" data-notification-close aria-label="${t('close')}">×</button>
        </header>
        <div class="notification-preferences">
          <label><input type="checkbox" data-dnd ${this.preferences.doNotDisturb ? 'checked' : ''}> ${t('doNotDisturb')}</label>
          <label>${t('visibleNotifications')} <select data-max-visible>
            ${[1, 2, 3, 4, 5].map(value => `<option value="${value}" ${value === this.preferences.maxVisible ? 'selected' : ''}>${value}</option>`).join('')}
          </select></label>
          <label>${t('notificationDuration')} <select data-duration>
            ${[3000, 5500, 8000, 10000].map(value => `<option value="${value}" ${value === this.preferences.duration ? 'selected' : ''}>${t('seconds', { count: value / 1000 })}</option>`).join('')}
          </select></label>
          <button type="button" class="confirm-btn" data-clear-history>${t('clearHistory')}</button>
        </div>
        <ol class="notification-history">${this.history.length ? this.history.map(item => `
          <li class="notification-history-item notification-${item.type}">
            <span class="sr-only">${t(TYPE_KEYS[item.type])}: </span>
            <span aria-hidden="true">${ICONS[item.type]}</span>
            <div><p>${this.escape(item.message)}${item.count > 1 ? ` (${item.count})` : ''}</p><time datetime="${new Date(item.timestamp).toISOString()}">${new Date(item.timestamp).toLocaleString()}</time></div>
          </li>`).join('') : `<li class="custom-empty">${t('noNotifications')}</li>`}</ol>
      </section>`;
    const close = () => {
      this.releaseFocus?.();
      overlay.remove();
      this.dialog = null;
      this.updateButton();
    };
    overlay.querySelector('[data-notification-close]')?.addEventListener('click', close);
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.querySelector('[data-dnd]')?.addEventListener('change', event => {
      this.preferences.doNotDisturb = event.target.checked;
      if (this.preferences.doNotDisturb) {
        this.queue = [];
        [...this.visible].forEach(item => this.dismiss(item.id));
      }
      this.save();
    });
    overlay.querySelector('[data-max-visible]')?.addEventListener('change', event => {
      this.preferences.maxVisible = Number(event.target.value);
      this.save();
      while (this.visible.length > this.preferences.maxVisible) {
        this.dismiss(this.visible.at(-1).id);
      }
      this.drain();
    });
    overlay.querySelector('[data-duration]')?.addEventListener('change', event => {
      this.preferences.duration = Number(event.target.value);
      this.save();
    });
    overlay.querySelector('[data-clear-history]')?.addEventListener('click', () => {
      this.history = [];
      this.save();
      close();
    });
    document.body.appendChild(overlay);
    this.dialog = overlay;
    this.button?.setAttribute('aria-expanded', 'true');
    this.releaseFocus = trapFocus(overlay.querySelector('.notification-center'), close, opener);
    overlay.querySelector('[data-notification-close]')?.focus();
  }

  escape(value) {
    const element = document.createElement('div');
    element.textContent = value;
    return element.innerHTML;
  }
}
