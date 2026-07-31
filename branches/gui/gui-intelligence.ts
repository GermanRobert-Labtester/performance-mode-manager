// Memory/Boot/Storage intelligence dashboard (zram, PSI, boot diff, I/O schedulers).
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

import {
  actionButton,
  actionResult,
  formatBytes,
  parseBootPlot,
  parseIntelligenceAction,
  parseSystemIntelligence,
} from './gui-intelligence-parse.js';
import type {
  BootPlotView,
  BootView,
  CpuThermalView,
  IntelligenceViewOptions,
  MemoryView,
  NetworkView,
  StorageView,
  SystemIntelligenceView,
} from './gui-intelligence-parse.js';

import { renderIntelligenceHtml } from './gui-intelligence-render.js';

export {
  parseBootPlot,
  parseIntelligenceAction,
  parseSystemIntelligence,
} from './gui-intelligence-parse.js';

export class IntelligenceView {
  readonly options: IntelligenceViewOptions;
  root: HTMLElement | null;
  data: SystemIntelligenceView | null;
  bootPlot: BootPlotView | null;
  listeners: AbortController | null;
  busy: boolean;
  refreshVersion: number;

  constructor(options: IntelligenceViewOptions) {
    this.options = options;
    this.root = null;
    this.data = null;
    this.bootPlot = null;
    this.listeners = null;
    this.busy = false;
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('intelligence-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-intel-refresh]')) {
        void this.refresh().catch(error => logWarn('Intelligence refresh failed:', error));
        return;
      }
      const button = target.closest<HTMLButtonElement>('[data-intel-action]');
      if (button && !this.busy) void this.handleAction(button);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.refreshVersion += 1;
    this.root = null;
    this.data = null;
    this.bootPlot = null;
    this.busy = false;
  }

  private async handleAction(button: HTMLButtonElement): Promise<void> {
    if (!this.options.onApplyFix) return;
    const fix = parseIntelligenceAction(button.dataset.intelAction, button.dataset, this.data);
    if (!fix) return;
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const result = actionResult(await this.options.onApplyFix(fix));
      if (result.success) {
        this.options.notify?.(t('intelActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.options.notify?.(result.error ?? t('intelActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Intelligence action failed:', error);
      this.options.notify?.(t('intelActionFailed'), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const version = ++this.refreshVersion;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('intelSampling'), { skeleton: true });
    const plotPromise = this.options.getBootPlotSvg
      ? this.options.getBootPlotSvg().catch(() => null)
      : Promise.resolve(null);
    try {
      const [rawData, rawPlot] = await Promise.all([this.options.getSystemIntelligence(), plotPromise]);
      const data = parseSystemIntelligence(rawData);
      if (!data) throw new TypeError('Invalid system intelligence snapshot');
      if (version !== this.refreshVersion || !this.root) return;
      this.data = data;
      this.bootPlot = parseBootPlot(rawPlot);
      this.render();
    } catch (error) {
      logWarn('Intelligence fetch failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.data = null;
      this.bootPlot = null;
      this.root.innerHTML = `${loadingState(t('intelFailed'), { error: true })}
        <button type="button" class="action-btn" data-intel-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
    }
  }

















  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderIntelligenceHtml(this.data, this.bootPlot);
    this.root.setAttribute('aria-busy', 'false');
  }
}
