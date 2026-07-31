// AMD CPU/APU/GPU dashboard — RyzenAdj, amdgpu telemetry, ROCm, AGESA.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { getSliderMetadata, isDangerousValue, clampSliderValue } from '../shared/tuning/slider-metadata.js';

import {
  DPM_LEVELS,
  actionButton,
  actionResult,
  isCard,
  parseAmdBenchmark,
  parseAmdCommand,
  parseAmdSnapshot,
} from './gui-amd-parse.js';
import type {
  AmdCommand,
  AmdGpuDevice,
  AmdSnapshot,
  AmdViewOptions,
} from './gui-amd-parse.js';

export {
  parseAmdCommand,
  parseAmdSnapshot,
  parseAmdBenchmark,
} from './gui-amd-parse.js';

import { renderAmdHtml, renderGpuPowerSlider } from './gui-amd-render.js';

export class AmdView {
  readonly options: AmdViewOptions;
  root: HTMLElement | null;
  data: AmdSnapshot | null;
  listeners: AbortController | null;
  busy: boolean;
  readonly previewPowerByCard: Map<string, number>;
  refreshVersion: number;

  constructor(options: AmdViewOptions) {
    this.options = options;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
    this.previewPowerByCard = new Map();
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('amd-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', event => void this.onClick(event), { signal: this.listeners.signal });
    this.root.addEventListener('input', event => this.onSliderInput(event), { signal: this.listeners.signal });
  }

  onSliderInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const slider = target.closest<HTMLInputElement>('[data-slider-preview]');
    const card = slider?.dataset.card;
    const metadata = getSliderMetadata('gpuPowerPercent');
    if (!slider || !isCard(card) || !metadata) return;
    const value = clampSliderValue(metadata, Number(slider.value));
    const container = slider.closest<HTMLElement>('.live-preview-slider');
    container?.classList.toggle('is-preview', true);
    const hint = container?.querySelector<HTMLElement>('[data-slider-hint]');
    const output = container?.querySelector<HTMLElement>('[data-slider-value]');
    const apply = container?.querySelector<HTMLButtonElement>('[data-amd-action="preview-power-apply"]');
    if (hint) hint.textContent = isDangerousValue(metadata, value) ? t('sliderDangerous') : t('sliderSafe');
    if (output) output.textContent = `${value}%`;
    if (apply) apply.disabled = false;
    this.previewPowerByCard.set(card, value);
  }

  renderGpuPowerSlider(device: AmdGpuDevice): string {
    return renderGpuPowerSlider(device, this.previewPowerByCard);
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.refreshVersion += 1;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.previewPowerByCard.clear();
  }

  private async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-amd-refresh]')) {
      await this.refresh().catch(error => logWarn('AMD refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const button = target.closest<HTMLButtonElement>('[data-amd-action]');
    if (!button) return;
    const command = parseAmdCommand(button.dataset.amdAction, button.dataset, this.data?.scenario?.profileId ?? null);
    if (!command) return;
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await this.runCommand(command, button);
    } catch (error) {
      logWarn('AMD action failed:', error);
      this.options.notify?.(t('amdActionFailed'), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  private async authenticate(): Promise<boolean> {
    const auth = await this.options.authenticateFresh();
    if (isJsonObject(auth) && auth.ok === true) return true;
    this.options.notify?.(t('amdAuthFailed'), 'warning');
    return false;
  }

  private async applyPrivileged(command: Exclude<AmdCommand,
    { readonly action: 'preview-power-revert' | 'preview-power-apply' | 'stress-test' }>): Promise<void> {
    if (!await this.authenticate()) return;
    let rawResult: unknown;
    let successMessage: string;
    if (command.action === 'apply-profile' || command.action === 'apply-scenario') {
      rawResult = await this.options.applyRyzenadjProfile(command.profileId);
      successMessage = command.action === 'apply-profile' ? t('amdProfileApplied') : t('amdScenarioApplied');
    } else if (command.action === 'install-service') {
      rawResult = await this.options.installRyzenadjService(command.profileId);
      successMessage = t('amdServiceInstalled');
    } else if (command.action === 'apply-pstate') {
      rawResult = await this.options.applyKernelParam('amd_pstate', command.mode);
      successMessage = t('amdPstateQueued');
    } else {
      rawResult = await this.options.applyAmdGpuDpmLevel({ card: command.card, level: command.level });
      successMessage = t('amdDpmApplied');
    }
    const result = actionResult(rawResult);
    this.options.notify?.(result.success ? successMessage : (result.error ?? t('amdActionFailed')), result.success ? 'success' : 'error');
    if (result.success && command.action !== 'install-service' && command.action !== 'apply-pstate') await this.refresh();
  }

  private async runCommand(command: AmdCommand, button: HTMLButtonElement): Promise<void> {
    if (command.action === 'preview-power-revert') {
      this.previewPowerByCard.delete(command.card);
      this.render();
      this.options.notify?.(t('sliderReverted'), 'info');
      return;
    }
    if (command.action === 'preview-power-apply') {
      const value = this.previewPowerByCard.get(command.card);
      if (value === undefined) return;
      this.previewPowerByCard.delete(command.card);
      button.disabled = true;
      button.closest('.live-preview-slider')?.classList.remove('is-preview');
      this.options.notify?.(t('sliderPreviewApplied', { value }), 'success');
      return;
    }
    if (command.action === 'stress-test') {
      const result = parseAmdBenchmark(await this.options.runBenchmark());
      const score = result.opsPerSec?.toFixed(0) ?? '—';
      this.options.notify?.(
        result.available ? `${t('amdStressDone')}: ${score} ops/s` : (result.note ?? t('amdBenchmarkUnavailable')),
        result.available ? 'success' : 'warning',
      );
      return;
    }
    await this.applyPrivileged(command);
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const version = ++this.refreshVersion;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('amdSampling'), { skeleton: true });
    try {
      const data = parseAmdSnapshot(await this.options.getAmdSnapshot());
      if (!data) throw new TypeError('Invalid AMD snapshot');
      if (version !== this.refreshVersion || !this.root) return;
      this.data = data;
      this.render();
    } catch (error) {
      logWarn('AMD fetch failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.data = null;
      this.root.innerHTML = `${loadingState(t('amdFailed'), { error: true })}
        <button type="button" class="action-btn" data-amd-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
    }
  }











  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderAmdHtml(this.data, this.previewPowerByCard);
  }
}
