// Unified firmware update dashboard + laptop/tower platform controls.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { buildProgressView, formatProgressBar, type ProgressView } from '../shared/ui/progress.js';

import {
  asBatteryThreshold,
  parseFirmwareCommand,
  parseFirmwareSnapshot,
  parseMutation,
} from './gui-firmware-parse.js';
import type {
  FirmwareSnapshot,
  FirmwareViewOptions,
} from './gui-firmware-parse.js';
import { runFirmwareAction } from './gui-firmware-actions.js';
import { progressHtml, renderFirmwarePanel } from './gui-firmware-render.js';

export {
  parseFirmwareCommand,
  parseFirmwareSnapshot,
} from './gui-firmware-parse.js';

export class FirmwareView {
  private root: HTMLElement | null = null;
  private data: FirmwareSnapshot | null = null;
  private listeners: AbortController | null = null;
  private busy = false;
  private progress: ProgressView | null = null;
  private progressStartedAt = 0;
  private progressTimer: ReturnType<typeof setInterval> | null = null;
  private refreshGeneration = 0;

  constructor(readonly options: FirmwareViewOptions) {}

  mount(): void {
    this.root = document.getElementById('firmware-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners?.abort();
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => {
      void this.onClick(event);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.refreshGeneration += 1;
    this.clearProgressTimer();
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.progress = null;
  }

  private clearProgressTimer(): void {
    if (this.progressTimer !== null) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  startProgress(description: string): void {
    this.clearProgressTimer();
    this.progressStartedAt = Date.now();
    this.progress = buildProgressView({ description, step: 1, totalSteps: 3, startedAt: this.progressStartedAt });
    const generation = this.refreshGeneration;
    this.progressTimer = setInterval(() => {
      // Drop in-flight timer work after destroy()/remount so DOM writes never
      // hit a torn-down view (BUG-02).
      if (generation !== this.refreshGeneration || !this.root || !this.progress) return;
      const elapsed = Date.now() - this.progressStartedAt;
      const step = elapsed < 400 ? 1 : elapsed < 1_200 ? 2 : 3;
      this.progress = buildProgressView({
        description: this.progress.description,
        step,
        totalSteps: 3,
        startedAt: this.progressStartedAt,
      });
      this.renderProgressBanner();
    }, 200);
    this.renderProgressBanner();
  }

  stopProgress(): void {
    this.clearProgressTimer();
    this.progress = null;
    this.renderProgressBanner();
  }

  private renderProgressBanner(): void {
    if (!this.root) return;
    const element = this.root.querySelector<HTMLElement>('[data-fw-progress]');
    if (!element) return;
    if (!this.progress) {
      element.innerHTML = '';
      element.hidden = true;
      return;
    }
    const progress = this.progress;
    const bar = formatProgressBar(progress.fraction, 24);
    const eta = progress.etaMs !== null ? `${Math.ceil(progress.etaMs / 1_000)}s` : '—';
    const reduced = document.body?.getAttribute('data-effects') === 'reduced';
    const spinner = progress.indeterminate && !reduced
      ? '<span class="progress-spinner" aria-hidden="true">⟳</span>'
      : '';
    element.hidden = false;
    element.innerHTML = `
      <div class="progress-banner-row">
        <span class="progress-description" style="color: var(${progress.token})">${escapeHtml(progress.description)}</span>
        ${progress.stepLabel ? `<span class="progress-step">${escapeHtml(progress.stepLabel)}</span>` : ''}
      </div>
      <pre class="progress-bar-line" aria-label="Progress">${bar}</pre>
      <div class="progress-banner-meta"><span>ETA ${escapeHtml(eta)}</span>${spinner}</div>`;
  }

  private async authenticate(): Promise<boolean> {
    const result = await this.options.authenticateFresh();
    return isJsonObject(result) && result.ok === true;
  }

  notifyMutation(value: unknown, message: string): boolean {
    const result = parseMutation(value);
    this.options.notify?.(
      result.success ? message : (result.error || t('fwActionFailed')),
      result.success ? 'success' : 'error',
    );
    return result.success;
  }

  async onClick(event: Event): Promise<void> {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-fw-refresh]')) {
      await this.refresh().catch((error: unknown) => logWarn('Firmware refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-fw-action]');
    if (!button) return;
    const command = parseFirmwareCommand(button.dataset.fwAction, button.dataset, this.data);
    if (!command) {
      this.options.notify?.(button.dataset.fwAction === 'stage-updates' ? t('fwNoUpdates') : t('fwActionFailed'), 'warning');
      return;
    }
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await this.dispatchCommand(command);
    } catch (error) {
      logWarn('Firmware action failed:', error);
      this.options.notify?.(t('fwActionFailed'), 'error');
    } finally {
      this.stopProgress();
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  private async dispatchCommand(command: NonNullable<ReturnType<typeof parseFirmwareCommand>>): Promise<void> {
    let threshold: number | null = null;
    if (command.action === 'battery-threshold') {
      const input = prompt(t('fwBatteryPrompt'), '80');
      if (input === null) return;
      threshold = asBatteryThreshold(input);
      if (threshold === null) {
        this.options.notify?.(t('fwActionFailed'), 'error');
        return;
      }
    }
    if (command.freshAuth && !await this.authenticate()) {
      this.options.notify?.(t('fwAuthFailed'), 'warning');
      return;
    }
    await this.runFirmwareAction(command, threshold);
  }

  private async runFirmwareAction(
    command: NonNullable<ReturnType<typeof parseFirmwareCommand>>,
    threshold: number | null,
  ): Promise<void> {
    await runFirmwareAction(this, command, threshold);
  }

  private progressHtml(): string {
    return progressHtml();
  }

  async refresh(): Promise<void> {
    const root = this.root;
    if (!root) return;
    const generation = ++this.refreshGeneration;
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = `${this.progressHtml()}${loadingState(t('fwSampling'), { skeleton: true })}`;
    this.startProgress(t('fwSampling'));
    try {
      const snapshot = parseFirmwareSnapshot(await this.options.getFirmwareSnapshot());
      if (!snapshot) throw new Error('Invalid firmware snapshot');
      if (generation !== this.refreshGeneration || this.root !== root) return;
      this.data = snapshot;
      this.stopProgress();
    } catch (error) {
      if (generation !== this.refreshGeneration || this.root !== root) return;
      logWarn('Firmware fetch failed:', error);
      this.stopProgress();
      root.innerHTML = `${loadingState(t('fwFailed'), { error: true })}
        <button type="button" class="action-btn" data-fw-refresh>${escapeHtml(t('retry'))}</button>`;
      root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render(): void {
    const root = this.root;
    const data = this.data;
    if (!root || !data) return;
    renderFirmwarePanel(root, data);
  }
}
