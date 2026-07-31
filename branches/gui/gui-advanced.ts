// Advanced kernel/I/O/network tuning: THP, NUMA, realtime sched, modules, TCP, RPS.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

import {
  WORKLOADS,
  actionButton,
  isBlockDevice,
  isWorkload,
  parseActionResult,
  parseAdvancedCommand,
  parseAdvancedSnapshot,
  severityBadge,
} from './gui-advanced-parse.js';
import type {
  AdvancedCommand,
  AdvancedSnapshot,
  AdvancedViewOptions,
  ModulesPanel,
  NumaPanel,
  RealtimePanel,
  Severity,
  TcpPanel,
  ThpPanel,
  Workload,
} from './gui-advanced-parse.js';

export {
  parseAdvancedCommand,
  parseAdvancedSnapshot,
} from './gui-advanced-parse.js';

import { renderAdvancedHtml } from './gui-advanced-render.js';

export class AdvancedView {
  readonly options: AdvancedViewOptions;
  root: HTMLElement | null;
  data: AdvancedSnapshot | null;
  workload: Workload;
  listeners: AbortController | null;
  busy: boolean;
  refreshVersion: number;

  constructor(options: AdvancedViewOptions) {
    this.options = options;
    this.root = null;
    this.data = null;
    this.workload = 'desktop';
    this.listeners = null;
    this.busy = false;
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('advanced-content');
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

  private async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-adv-refresh]')) {
      await this.refresh().catch(error => logWarn('Advanced refresh failed:', error));
      return;
    }
    const workloadButton = target.closest<HTMLElement>('[data-adv-workload]');
    if (workloadButton && !this.busy) {
      await this.handleWorkloadClick(workloadButton);
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-adv-action]');
    if (!button || this.busy) return;
    const command = parseAdvancedCommand(button.dataset.advAction, button.dataset);
    if (command) await this.handleAction(button, command);
  }

  private async handleWorkloadClick(workloadButton: HTMLElement): Promise<void> {
    const workload = workloadButton.dataset.advWorkload;
    if (!isWorkload(workload)) return;
    // setWorkload can reject outright (a dead IPC channel), not just report
    // failure. The listener discards this promise, so an escape here would be
    // an unhandled rejection and a button that silently does nothing.
    let result;
    try {
      result = parseActionResult(await this.options.setWorkload(workload));
    } catch (error) {
      logWarn('Workload change failed:', error);
      this.options.notify?.(t('advActionFailed'), 'error');
      return;
    }
    if (!result.success) {
      this.options.notify?.(result.error ?? t('advActionFailed'), 'error');
      return;
    }
    this.workload = workload;
    await this.refresh();
  }

  private async handleAction(button: HTMLButtonElement, command: AdvancedCommand): Promise<void> {
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      let rawResult: unknown;
      if (command.action === 'applyThp') rawResult = await this.options.applyThpPolicy(command.policy);
      else if (command.action === 'applyTcp') rawResult = await this.options.applyTcpCongestion(command.algorithm);
      else if (command.action === 'applyRealtime') rawResult = await this.options.applyRealtimeSched(command.pid, command.priority);
      else if (command.action === 'applyIoScheduler') {
        rawResult = await this.options.applyIntelligenceFix({
          type: 'applyIoScheduler',
          params: { device: command.device, scheduler: command.scheduler },
        });
      } else rawResult = await this.options.applyBlockReadahead(command.device, command.kb);
      const result = parseActionResult(rawResult);
      if (result.success) {
        this.options.notify?.(t('advActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.options.notify?.(result.error ?? t('advActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Advanced action failed:', error);
      this.options.notify?.(t('advActionFailed'), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const version = ++this.refreshVersion;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('advSampling'));
    try {
      const data = parseAdvancedSnapshot(await this.options.getAdvancedTuningSnapshot(this.workload), this.workload);
      if (!data) throw new TypeError('Invalid advanced tuning snapshot');
      if (version !== this.refreshVersion || !this.root) return;
      this.data = data;
      this.workload = data.workload;
      this.render();
    } catch (error) {
      logWarn('Advanced snapshot failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.data = null;
      this.root.innerHTML = `<p class="error-msg">${escapeHtml(t('advFailed'))}</p>
        <button type="button" class="action-btn" data-adv-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      if (version === this.refreshVersion) this.root?.removeAttribute('aria-busy');
    }
  }



























  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderAdvancedHtml(this.data, this.workload);
  }
}
