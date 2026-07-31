// System administration: package boot impact, systemd security, timers, config, desktop.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

import {
  actionButton,
  mutationResult,
  parseSystemOpsSnapshot,
  parseSystemdCommand,
} from './gui-systemd-parse.js';
import type {
  KernelCategory,
  MutationResult,
  SystemOpsSnapshot,
  SystemdViewOptions,
} from './gui-systemd-parse.js';
import { dispatchSystemdCommand } from './gui-systemd-actions.js';

export {
  parseSystemdCommand,
  parseSystemOpsSnapshot,
} from './gui-systemd-parse.js';

export class SystemdView {
  private root: HTMLElement | null = null;
  data: SystemOpsSnapshot | null = null;
  filterCategory: KernelCategory = 'all';
  private listeners: AbortController | null = null;
  private busy = false;
  private refreshGeneration = 0;

  constructor(readonly options: SystemdViewOptions) {}

  mount(): void {
    this.root = document.getElementById('systemd-content');
    if (!this.root) return;
    this.listeners?.abort();
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => {
      void this.onClick(event);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.refreshGeneration += 1;
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  private async authenticate(): Promise<boolean> {
    const result = await this.options.authenticateFresh();
    return isJsonObject(result) && result.ok === true;
  }

  notifyResult(result: MutationResult, successMessage: string): void {
    this.options.notify?.(
      result.success ? successMessage : (result.error || t('sysActionFailed')),
      result.success ? 'success' : 'error',
    );
  }

  async onClick(event: Event): Promise<void> {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-sys-refresh]')) {
      await this.refresh().catch((error: unknown) => logWarn('System ops refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-sys-action]');
    const command = button ? parseSystemdCommand(button.dataset.sysAction, button.dataset) : null;
    if (!button) return;
    if (!command) {
      this.options.notify?.(t('sysActionFailed'), 'error');
      return;
    }
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const authOk = !command.freshAuth || await this.authenticate();
      if (!authOk) {
        this.options.notify?.(t('sysAuthFailed'), 'warning');
      } else {
        await this.dispatchCommand(command);
      }
    } catch (error) {
      logWarn('System action failed:', error);
      this.options.notify?.(t('sysActionFailed'), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  private async dispatchCommand(command: NonNullable<ReturnType<typeof parseSystemdCommand>>): Promise<void> {
    await dispatchSystemdCommand(this, command);
  }

  async refresh(): Promise<void> {
    const root = this.root;
    if (!root) return;
    const generation = ++this.refreshGeneration;
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = loadingState(t('sysSampling'), { skeleton: true });
    try {
      const snapshot = parseSystemOpsSnapshot(await this.options.getSystemOpsSnapshot());
      if (!snapshot) throw new Error('Invalid system operations snapshot');
      if (generation !== this.refreshGeneration || this.root !== root) return;
      this.data = snapshot;
    } catch (error) {
      if (generation !== this.refreshGeneration || this.root !== root) return;
      logWarn('System ops fetch failed:', error);
      root.innerHTML = `${loadingState(t('sysFailed'), { error: true })}
        <button type="button" class="action-btn" data-sys-refresh>${escapeHtml(t('retry'))}</button>`;
      root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  private renderKernelParams(): string {
    const data = this.data;
    if (!data) return '';
    const params = data.kernelParams.filter((param) =>
      this.filterCategory === 'all' || param.category === this.filterCategory);
    const categories: readonly KernelCategory[] = ['all', 'amd', 'gpu', 'io', 'security', 'network', 'general'];
    const filters = categories.map((category) => actionButton(
      category,
      'filter-category',
      `data-category="${category}" aria-pressed="${category === this.filterCategory}"`,
    )).join(' ');
    return `
      <p class="monitor-hint">${escapeHtml(t('sysBootBackend'))}: ${escapeHtml(data.bootBackend.backend)} (${escapeHtml(data.bootBackend.distroFamily)})</p>
      <div class="monitor-controls">${filters}</div>
      <div class="services-list">${params.slice(0, 12).map((param) => `
        <div class="service-item">
          <span class="item-name">${escapeHtml(param.key)} <span class="pill">${escapeHtml(param.category)}</span></span>
          <span class="item-description">${escapeHtml(param.source)} · boot ${escapeHtml(param.booted)} · pending ${escapeHtml(param.pending)}</span>
        </div>`).join('') || `<p>${escapeHtml(t('sysNoParams'))}</p>`}
      </div>`;
  }

  render(): void {
    const data = this.data;
    const root = this.root;
    if (!root || !data) return;
    const { boot, kernelTuning, packages } = data;
    root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-sys-refresh>${escapeHtml(t('sysRefresh'))}</button>
        ${actionButton(t('sysCommitEtc'), 'commit-etc')}
        ${actionButton(t('sysApplyDracut'), 'apply-dracut')}
        ${actionButton(t('sysRegenInitrd'), 'regen-initrd')}
        ${actionButton(t('sysKconfigTune'), 'kconfig-tune')}
      </div>
      ${section(t('sysBootOptTitle'), `
        <p class="monitor-hint">${escapeHtml(boot.hardware.rootFs)} · NVMe ${boot.hardware.hasNvme ? t('intelActive') : t('intelInactive')} · laptop ${boot.hardware.isLaptop ? t('intelActive') : t('intelInactive')}</p>
        <p class="monitor-hint">${escapeHtml(t('sysOmitModules'))}: ${boot.omitModuleCount} · est. −${boot.estimatedSavingsSec?.toFixed(1) ?? '—'}s initrd</p>
        <p class="monitor-hint">${escapeHtml(boot.hostonly.recommendation)} — ${escapeHtml(boot.hostonly.reason)}</p>
        <p class="monitor-hint">${escapeHtml(boot.hostonly.fallbackNote)}</p>
        <p class="monitor-hint">${escapeHtml(t('sysInitrd'))}: ${boot.initrd.sizeMb?.toFixed(1) ?? '—'} MiB · ${escapeHtml(boot.initrd.path)}</p>
        <p class="monitor-hint">${escapeHtml(t('sysMicrocode'))}: ${boot.microcode.ok ? t('intelActive') : t('intelInactive')} · rev ${escapeHtml(boot.microcode.loadedRevision)}</p>
        ${boot.microcode.issues.map((issue) => `<p class="monitor-hint">${escapeHtml(issue)}</p>`).join('')}
        <p class="monitor-hint">${escapeHtml(t('sysCompression'))}: ${escapeHtml(boot.pareto.recommendedLabel)} (${escapeHtml(boot.pareto.note)})</p>
        ${boot.pareto.points.map((point) => `<p class="monitor-hint">${escapeHtml(point.label)}: ${point.sizeMb?.toFixed(0) ?? '—'} MiB · ~${point.decompressSec?.toFixed(2) ?? '—'}s decompress</p>`).join('')}
        <pre class="monitor-hint">${escapeHtml(boot.optimizedConf.slice(0, 500))}</pre>`)}
      ${section(t('sysKernelTuneTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysPreempt'))}: ${escapeHtml(kernelTuning.preemption)} → ${escapeHtml(kernelTuning.recommended)}</p>
        <p class="monitor-hint">${escapeHtml(kernelTuning.preemptNote)}</p>
        <p class="monitor-hint">${escapeHtml(t('sysAudioPreempt'))}: ${escapeHtml(kernelTuning.audioTarget)}</p>
        <div class="services-list">${kernelTuning.schedulers.map((scheduler) => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(scheduler.key)}</span>
            <span class="item-description">${escapeHtml(scheduler.current)} (default ${scheduler.defaultValue ?? '—'}) · ${escapeHtml(scheduler.note)}</span>
            ${scheduler.defaultValue === null ? '' : actionButton(t('sysSchedReset'), 'sched-default', `data-sched-key="${escapeHtml(scheduler.key)}" data-sched-default="${scheduler.defaultValue}"`)}
          </div>`).join('')}</div>
        <p class="monitor-hint">${escapeHtml(t('sysKconfigNext'))}: ${escapeHtml(kernelTuning.nextKey)}</p>
        <p class="monitor-hint">${escapeHtml(kernelTuning.note)}</p>`)}
      ${section(t('sysPackageTitle'), `
        <p class="monitor-hint">${packages.packageCount} ${escapeHtml(t('sysPackagesPending'))} · Δboot ~${packages.estimatedBootDeltaSec?.toFixed(1) ?? '—'}s</p>
        ${packages.warnings.map((warning) => `<p class="monitor-hint">${escapeHtml(warning)}</p>`).join('')}
        ${packages.kernelUpdates.slice(0, 3).map((kernel) => `<p class="monitor-hint">kernel: ${escapeHtml(kernel.name)} → ${escapeHtml(kernel.pending)}</p>`).join('')}`)}
      ${section(t('sysSecurityTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysUnsafeCount'))}: ${data.systemd.security.unsafeCount} · MAC: ${escapeHtml(data.systemd.mac.name)}</p>
        <p class="monitor-hint">${escapeHtml(data.systemd.mac.hardeningNote)}</p>
        <div class="services-list">${data.systemd.security.services.slice(0, 10).map((service) => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(service.unit)}</span>
            <span class="item-description">exposure ${service.exposure ?? '—'} · ${escapeHtml(service.predicate)}</span>
            ${service.canInspect ? actionButton(t('sysInspect'), 'inspect-unit', `data-unit="${escapeHtml(service.unit)}"`) : ''}
            ${service.canHarden ? actionButton(t('sysHarden'), 'harden', `data-unit="${escapeHtml(service.unit)}"`) : ''}
          </div>`).join('') || `<p>${escapeHtml(t('sysNoSecurity'))}</p>`}
        </div>
        ${data.unitDetail?.available ? `<pre class="monitor-hint">${escapeHtml(data.unitDetail.hardeningPreview.slice(0, 600))}</pre>` : ''}
        ${data.unitDetail && !data.unitDetail.available && data.unitDetail.error ? `<p class="monitor-hint">${escapeHtml(data.unitDetail.error)}</p>` : ''}`)}
      ${section(t('sysTimersTitle'), `
        <p class="monitor-hint">${data.systemd.timers.count} timers · ${data.systemd.timers.collisions.length} ${escapeHtml(t('sysCollisions'))}</p>
        ${data.systemd.timers.collisions.slice(0, 3).map((collision) => `<p class="monitor-hint">${escapeHtml(collision.slot)}: ${escapeHtml(collision.units.join(', '))}</p>`).join('')}`)}
      ${section(t('sysCronTitle'), `
        <div class="services-list">${data.cron.slice(0, 8).map((entry) => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(entry.schedule)}</span>
            <span class="item-description">${escapeHtml(entry.command.slice(0, 80))}</span>
            ${entry.canMigrate ? actionButton(t('sysMigrate'), 'migrate-cron', `data-cron-id="${escapeHtml(entry.id)}"`) : ''}
          </div>`).join('') || `<p>${escapeHtml(t('sysNoCron'))}</p>`}
        </div>`)}
      ${section(t('sysConfigTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysEtcRepo'))}: ${escapeHtml(data.config.repoDir)}</p>
        <p class="monitor-hint">sysctl conflicts: ${data.config.sysctlConflictCount} · initramfs: ${escapeHtml(data.config.initramfsBackend)}</p>
        ${data.config.suggestions.slice(0, 3).map((suggestion) => `<p class="monitor-hint">→ ${escapeHtml(suggestion.key)}: ${escapeHtml(suggestion.reason)}</p>`).join('')}`)}
      ${section(t('sysKernelTitle'), this.renderKernelParams())}
      ${section(t('sysDesktopTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysAutostart'))}: ${data.desktop.autostartCount} enabled · ${escapeHtml(data.desktop.wayland.desktop)} / ${escapeHtml(data.desktop.wayland.sessionType)}</p>
        <p class="monitor-hint">Flatpak background: ${data.desktop.flatpakCount}</p>
        ${data.desktop.wayland.tunables.slice(0, 4).map((tunable) => `<p class="monitor-hint">${escapeHtml(tunable.key)}: ${escapeHtml(tunable.description)}</p>`).join('')}`)}
    `;
    root.setAttribute('aria-busy', 'false');
  }
}
