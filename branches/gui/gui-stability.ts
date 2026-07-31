// Stability, responsiveness, and deep power: watchdog, OOM, scheduler, priorities, C-states.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';

import {
  actionResult,
  badge,
  button,
  isWatchdogKey,
  parseStabilityCommand,
  parseStabilitySnapshot,
} from './gui-stability-parse.js';
import type {
  StabilityCommand,
  StabilitySnapshot,
  StabilityViewOptions,
} from './gui-stability-parse.js';

export {
  parseStabilityCommand,
  parseStabilitySnapshot,
} from './gui-stability-parse.js';

import { renderStabilityHtml } from './gui-stability-render.js';

export class StabilityView {
  readonly options: StabilityViewOptions;
  root: HTMLElement | null;
  data: StabilitySnapshot | null;
  busy: boolean;
  listeners: AbortController | null;
  refreshVersion: number;

  constructor(options: StabilityViewOptions) {
    this.options = options;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('stability-content');
    if (!this.root) return;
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

  async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-st-refresh]')) {
      await this.refresh().catch(error => logWarn('Stability refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const element = target.closest<HTMLButtonElement>('[data-st-action]');
    if (!element) return;
    const command = parseStabilityCommand(element.dataset.stAction, element.dataset);
    if (command) await this.runCommand(element, command);
  }

  private async runCommand(element: HTMLButtonElement, command: StabilityCommand): Promise<void> {
    this.busy = true;
    element.setAttribute('aria-busy', 'true');
    try {
      const auth = await this.options.authenticateFresh();
      if (!isJsonObject(auth) || auth.ok !== true) {
        this.options.notify?.(t('stAuthFailed'), 'warning');
        return;
      }
      const result = actionResult(await this.execute(command));
      if (result.success) {
        this.options.notify?.(t('stActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.options.notify?.(result.error ?? t('stActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Stability action failed:', error);
      this.options.notify?.(t('stActionFailed'), 'error');
    } finally {
      this.busy = false;
      element.removeAttribute('aria-busy');
    }
  }

  private execute(command: StabilityCommand): Promise<unknown> {
    let __result: Promise<unknown>;

    if (command.action === 'watchdog') __result = this.options.applyWatchdogSysctl(command.key, command.value);
    else if (command.action === 'panic') __result = this.options.applyPanicSysctl(command.key, command.value);
    else if (command.action === 'scheduler-preset') __result = this.options.applySchedulerPreset(command.preset);
    else if (command.action === 'nice') __result = this.options.applyProcessNice(command.pid, command.nice);
    else if (command.action === 'ionice') __result = this.options.applyProcessIonice(command.pid, command.ioClass, command.level);
    else if (command.action === 'cpulimit') __result = this.options.applyCpulimit(command.pid, command.limit);
    else __result = this.options.setSystemdWatchdog('30s', '10min');
    return __result;
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const version = ++this.refreshVersion;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('stSampling'));
    try {
      const data = parseStabilitySnapshot(await this.options.getDesktopStabilitySnapshot());
      if (!data) throw new TypeError('Invalid desktop stability snapshot');
      if (version !== this.refreshVersion || !this.root) return;
      this.data = data;
      this.render();
    } catch (error) {
      logWarn('Stability fetch failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.data = null;
      this.root.innerHTML = `<p>${escapeHtml(t('stFailed'))}</p><button type="button" class="action-btn" data-st-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      if (version === this.refreshVersion) this.root?.removeAttribute('aria-busy');
    }
  }























  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderStabilityHtml(this.data);
  }
}
