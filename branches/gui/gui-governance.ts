// Process governance: impact ranker, cgroup limits, Flatpak, reports, snapshots.
import { escapeHtml, loadingState, programName } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';

import {
  nonEmptyText,
  parseActionResult,
  parseBenchmarkResult,
  parseConfigSnapshots,
  parseGovernanceSnapshot,
} from './gui-governance-parse.js';
import type {
  ConfigSnapshot,
  GovernanceAction,
  GovernanceSnapshot,
  GovernanceViewOptions,
  NoticeLevel,
} from './gui-governance-parse.js';
import {
  renderGovernancePanel,
  renderLimitControlsHtml,
} from './gui-governance-render.js';

export {
  parseGovernanceSnapshot,
  parseConfigSnapshots,
  parseBenchmarkResult,
} from './gui-governance-parse.js';

export class GovernanceView {
  readonly getGovernanceSnapshot: () => Promise<unknown>;
  readonly setCgroupLimits: GovernanceViewOptions['setCgroupLimits'];
  readonly removeCgroupLimits: GovernanceViewOptions['removeCgroupLimits'];
  readonly generateHealthReport: () => Promise<unknown>;
  readonly listConfigSnapshots: () => Promise<unknown>;
  readonly rollbackConfigSnapshot: (id: string) => Promise<unknown>;
  readonly runBenchmark: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  data: GovernanceSnapshot | null;
  snapshots: ConfigSnapshot[];
  listeners: AbortController | null;
  selectedPid: number | null;
  busy: boolean;

  constructor({
    getGovernanceSnapshot,
    setCgroupLimits,
    removeCgroupLimits,
    generateHealthReport,
    listConfigSnapshots,
    rollbackConfigSnapshot,
    runBenchmark,
    notify,
  }: GovernanceViewOptions) {
    this.getGovernanceSnapshot = getGovernanceSnapshot;
    this.setCgroupLimits = setCgroupLimits;
    this.removeCgroupLimits = removeCgroupLimits;
    this.generateHealthReport = generateHealthReport;
    this.listConfigSnapshots = listConfigSnapshots;
    this.rollbackConfigSnapshot = rollbackConfigSnapshot;
    this.runBenchmark = runBenchmark;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.snapshots = [];
    this.listeners = null;
    this.selectedPid = null;
    this.busy = false;
  }

  mount(): void {
    this.root = document.getElementById('governance-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => void this.onClick(event), { signal: this.listeners.signal });
    this.root.addEventListener('input', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const slider = target.closest<HTMLInputElement>('[data-gov-slider]');
      const sliderName = slider?.dataset.govSlider;
      if (!slider || !sliderName || !this.root) return;
      const output = this.root.querySelector(`[data-gov-slider-value="${sliderName}"]`);
      if (output) output.textContent = slider.value;
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.snapshots = [];
    this.selectedPid = null;
    this.busy = false;
  }

  async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-gov-refresh]')) {
      await this.refresh().catch(error => logWarn('Governance refresh failed:', error));
      return;
    }
    const select = target.closest<HTMLElement>('[data-gov-select-pid]');
    if (select) {
      const pid = Number.parseInt(select.dataset.govSelectPid ?? '', 10);
      if (Number.isInteger(pid) && pid > 0) {
        this.selectedPid = pid;
        this.render();
      }
      return;
    }
    if (this.busy) return;
    const button = target.closest<HTMLButtonElement>('[data-gov-action]');
    const action = button?.dataset.govAction;
    const isLimitAction = action === 'apply-limits' || action === 'clear-limits';
    const isReportAction = action === 'health-report' || action === 'benchmark' || action === 'rollback';
    if (!button || !action || (!isLimitAction && !isReportAction)) return;
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await this.runAction(action as GovernanceAction, button);
    } catch (error) {
      logWarn('Governance action failed:', error);
      this.notify?.(t('govActionFailed'), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  private async runAction(action: GovernanceAction, button: HTMLButtonElement): Promise<void> {
    if (action === 'apply-limits') {
      await this.applyLimits();
      return;
    }
    if (action === 'clear-limits') {
      await this.clearLimits();
      return;
    }
    if (action === 'health-report') {
      await this.copyHealthReport();
      return;
    }
    if (action === 'benchmark') {
      await this.runBenchmarkAction();
      return;
    }
    await this.rollbackSnapshot(button);
  }

  private async applyLimits(): Promise<void> {
    const pid = this.selectedPid;
    const cpu = Number(this.root?.querySelector<HTMLInputElement>('[data-gov-slider="cpu"]')?.value ?? NaN);
    const memoryMb = Number(this.root?.querySelector<HTMLInputElement>('[data-gov-slider="mem"]')?.value ?? NaN);
    if (pid === null || !Number.isFinite(cpu) || !Number.isFinite(memoryMb)) return;
    const result = parseActionResult(await this.setCgroupLimits({ pid, cpuCores: cpu, memoryMb }));
    this.notify?.(result.success ? t('govLimitApplied') : (result.error ?? t('govActionFailed')), result.success ? 'success' : 'error');
    if (result.success) await this.refresh();
  }

  private async clearLimits(): Promise<void> {
    if (this.selectedPid === null) return;
    const result = parseActionResult(await this.removeCgroupLimits({ pid: this.selectedPid }));
    this.notify?.(result.success ? t('govLimitCleared') : (result.error ?? t('govActionFailed')), result.success ? 'success' : 'error');
    if (result.success) await this.refresh();
  }

  private async copyHealthReport(): Promise<void> {
    const report = await this.generateHealthReport();
    const markdown = isJsonObject(report) ? nonEmptyText(report.markdown) : null;
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      this.notify?.(t('govReportCopied'), 'success');
    } catch (error) {
      logWarn('Governance report copy failed:', error);
      this.notify?.(t('govActionFailed'), 'error');
    }
  }

  private async runBenchmarkAction(): Promise<void> {
    const result = parseBenchmarkResult(await this.runBenchmark());
    const score = result.opsPerSec === null ? '—' : result.opsPerSec.toFixed(0);
    this.notify?.(
      result.available ? `${t('govBenchmarkDone')}: ${score} ops/s` : (result.note ?? t('govBenchmarkUnavailable')),
      result.available ? 'success' : 'warning',
    );
  }

  private async rollbackSnapshot(button: HTMLButtonElement): Promise<void> {
    const id = button.dataset.snapshotId;
    if (!id || !/^\d{10,}$/.test(id)) return;
    const result = parseActionResult(await this.rollbackConfigSnapshot(id));
    this.notify?.(result.success ? t('govRollbackDone') : (result.error ?? t('govActionFailed')), result.success ? 'success' : 'error');
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('govSampling'), { skeleton: true });
    try {
      const [rawData, rawSnapshots] = await Promise.all([
        this.getGovernanceSnapshot(),
        this.listConfigSnapshots(),
      ]);
      const data = parseGovernanceSnapshot(rawData);
      if (!data) throw new TypeError('Invalid governance snapshot');
      this.data = data;
      this.snapshots = parseConfigSnapshots(rawSnapshots);
      if (this.selectedPid) {
        const stillExists = data.processes.ranked.some(process => process.pid === this.selectedPid);
        if (!stillExists) this.selectedPid = data.processes.ranked[0]?.pid ?? null;
      } else {
        this.selectedPid = data.processes.ranked[0]?.pid ?? null;
      }
    } catch (error) {
      logWarn('Governance fetch failed:', error);
      this.root.innerHTML = `${loadingState(t('govFailed'), { error: true })}
        <button type="button" class="action-btn" data-gov-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  renderLimitControls(): string {
    return renderLimitControlsHtml(this.data, this.selectedPid);
  }

  render(): void {
    if (!this.root || !this.data) return;
    renderGovernancePanel(this.root, this.data, this.snapshots, this.selectedPid);
  }
}
