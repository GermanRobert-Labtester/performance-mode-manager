// System health: DNS cache, journal, USB, coredumps, SMART, packages, locale, timers, dmesg.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';

import {
  JOURNAL_CRIT_BYTES,
  actionResult,
  badge,
  button,
  formatBytes,
  parseHealthCommand,
  parseHealthSnapshot,
  rows,
} from './gui-health-parse.js';
import type {
  HealthCommand,
  HealthSnapshot,
  HealthViewOptions,
} from './gui-health-parse.js';

export {
  parseHealthCommand,
  parseHealthSnapshot,
} from './gui-health-parse.js';

import { renderHealthHtml } from './gui-health-render.js';

export class HealthView {
  readonly options: HealthViewOptions;
  root: HTMLElement | null;
  data: HealthSnapshot | null;
  listeners: AbortController | null;
  busy: boolean;
  refreshVersion: number;

  constructor(options: HealthViewOptions) {
    this.options = options;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('health-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', event => void this.onClick(event), { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.refreshVersion += 1;
    this.root = null;
    this.data = null;
    this.busy = false;
  }

  private async authenticate(): Promise<boolean> {
    const result = await this.options.authenticateFresh();
    if (isJsonObject(result) && result.ok === true) return true;
    this.options.notify?.(t('hlAuthFailed'), 'warning');
    return false;
  }

  private async execute(command: HealthCommand): Promise<unknown> {
    let __result: Promise<unknown>;

    if (command.action === 'vacuum-journal') __result = this.options.vacuumJournal(command.size);
    else if (command.action === 'journal-max') __result = this.options.setJournaldMaxUse(command.value);
    else if (command.action === 'usb-toggle') __result = this.options.setUsbAutosuspend(command.path, command.enabled);
    else if (command.action === 'purge-coredump') __result = this.options.purgeCoredumps();
    else if (command.action === 'coredump-conf') __result = this.options.updateCoredumpConf(command.patch);
    else if (command.action === 'install-motd') __result = this.options.installMotdScript(command.script);
    else if (command.action === 'clean-cache') __result = this.options.cleanPackageCache(command.category);
    else __result = this.options.applyDnsOverTls(command.provider);
    return __result;
  }

  private async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-hl-refresh]')) {
      await this.refresh().catch(error => logWarn('Health refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const element = target.closest<HTMLButtonElement>('[data-hl-action]');
    if (!element) return;
    const command = parseHealthCommand(element.dataset.hlAction, element.dataset, this.data);
    if (command) await this.runCommand(element, command);
  }

  private async runCommand(element: HTMLButtonElement, command: HealthCommand): Promise<void> {
    this.busy = true;
    element.setAttribute('aria-busy', 'true');
    try {
      if (command.freshAuth && !await this.authenticate()) return;
      const result = actionResult(await this.execute(command));
      if (result.success) {
        this.options.notify?.(t('hlActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.options.notify?.(result.error ?? t('hlActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Health action failed:', error);
      this.options.notify?.(t('hlActionFailed'), 'error');
    } finally {
      this.busy = false;
      element.removeAttribute('aria-busy');
    }
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const version = ++this.refreshVersion;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('hlSampling'));
    try {
      const data = parseHealthSnapshot(await this.options.getSystemHealthSnapshot());
      if (!data) throw new TypeError('Invalid system health snapshot');
      if (version !== this.refreshVersion || !this.root) return;
      this.data = data;
      this.render();
    } catch (error) {
      logWarn('Health refresh failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.data = null;
      this.root.innerHTML = `<p>${escapeHtml(t('hlFailed'))}</p><button type="button" class="action-btn" data-hl-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      if (version === this.refreshVersion && this.root) this.root.removeAttribute('aria-busy');
    }
  }





































  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderHealthHtml(this.data);
  }
}
