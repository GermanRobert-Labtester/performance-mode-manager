// System administration: package boot impact, systemd security, timers, config, desktop.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-sys-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

export class SystemdView {
  constructor({
    getSystemOpsSnapshot,
    previewHardening,
    applyHardening,
    migrateCron,
    commitEtcConfig,
    applyDracutOptimized,
    regenerateInitramfs,
    applySchedulerTunable,
    runKconfigTuneStep,
    getServiceSecurityDetail,
    authenticateFresh,
    notify,
  }) {
    this.getSystemOpsSnapshot = getSystemOpsSnapshot;
    this.previewHardening = previewHardening;
    this.applyHardening = applyHardening;
    this.migrateCron = migrateCron;
    this.commitEtcConfig = commitEtcConfig;
    this.applyDracutOptimized = applyDracutOptimized;
    this.regenerateInitramfs = regenerateInitramfs;
    this.applySchedulerTunable = applySchedulerTunable;
    this.runKconfigTuneStep = runKconfigTuneStep;
    this.getServiceSecurityDetail = getServiceSecurityDetail;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filterCategory = 'all';
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('systemd-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(e) {
    if (e.target.closest('[data-sys-refresh]')) {
      await this.refresh().catch(err => logWarn('System ops refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const btn = e.target.closest('[data-sys-action]');
    if (!btn) return;
    const action = btn.dataset.sysAction;
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      if (action === 'commit-etc') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('sysAuthFailed'), 'warning'); return; }
        const result = await this.commitEtcConfig('gui-snapshot');
        this.notify?.(result?.success ? t('sysEtcCommitted') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'harden') {
        const unit = btn.dataset.unit;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('sysAuthFailed'), 'warning'); return; }
        const result = await this.applyHardening(unit);
        this.notify?.(result?.success ? t('sysHardenApplied') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
      } else if (action === 'migrate-cron') {
        const id = btn.dataset.cronId;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('sysAuthFailed'), 'warning'); return; }
        const result = await this.migrateCron(id);
        this.notify?.(result?.success ? t('sysCronMigrated') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'filter-category') {
        this.filterCategory = btn.dataset.category ?? 'all';
        this.render();
      } else if (action === 'inspect-unit') {
        const unit = btn.dataset.unit;
        const detail = await this.getServiceSecurityDetail(unit);
        this.data._unitDetail = detail;
        this.render();
      } else if (action === 'apply-dracut') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('sysAuthFailed'), 'warning'); return; }
        const result = await this.applyDracutOptimized();
        this.notify?.(result?.success ? t('sysDracutApplied') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'regen-initrd') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('sysAuthFailed'), 'warning'); return; }
        const result = await this.regenerateInitramfs();
        this.notify?.(result?.success ? t('sysInitrdRegen') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
      } else if (action === 'kconfig-tune') {
        const result = await this.runKconfigTuneStep();
        this.notify?.(t('sysKconfigTuneDone', { score: result?.run?.score ?? '—' }), 'success');
        await this.refresh();
      } else if (action === 'sched-default') {
        const key = btn.dataset.schedKey;
        const def = Number(btn.dataset.schedDefault);
        const result = await this.applySchedulerTunable(key, def);
        this.notify?.(result?.success ? t('sysSchedApplied') : (result?.error || t('sysActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      }
    } catch (error) {
      logWarn('System action failed:', error);
      this.notify?.(t('sysActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('sysSampling'), { skeleton: true });
    try {
      this.data = await this.getSystemOpsSnapshot();
    } catch (error) {
      logWarn('System ops fetch failed:', error);
      this.root.innerHTML = `${loadingState(t('sysFailed'), { error: true })}
        <button type="button" class="action-btn" data-sys-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  renderKernelParams() {
    const params = (this.data?.kernelParams ?? []).filter(p =>
      this.filterCategory === 'all' || p.category === this.filterCategory);
    const cats = ['all', 'amd', 'gpu', 'io', 'security', 'network', 'general'];
    const filters = cats.map(c => actionButton(c, 'filter-category', `data-category="${c}"`)).join(' ');
    return `
      <p class="monitor-hint">${escapeHtml(t('sysBootBackend'))}: ${escapeHtml(this.data?.bootBackend?.backend ?? '—')} (${escapeHtml(this.data?.bootBackend?.distroFamily ?? '')})</p>
      <div class="monitor-controls">${filters}</div>
      <div class="services-list">${params.slice(0, 12).map(p => `
        <div class="service-item">
          <span class="item-name">${escapeHtml(p.key)} <span class="pill">${escapeHtml(p.category)}</span></span>
          <span class="item-description">${escapeHtml(p.source)} · boot ${escapeHtml(p.booted ?? '—')} · pending ${escapeHtml(p.pending ?? '—')}</span>
        </div>`).join('') || `<p>${escapeHtml(t('sysNoParams'))}</p>`}
      </div>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const pkg = this.data.packages?.prediction ?? {};
    const security = this.data.systemd?.security?.services ?? [];
    const timers = this.data.systemd?.timers?.timers ?? [];
    const timerOpt = this.data.systemd?.timers?.optimization ?? {};
    const mac = this.data.systemd?.mac ?? {};
    const cron = this.data.cron?.entries ?? [];
    const desktop = this.data.desktop ?? {};
    const config = this.data.config ?? {};
    const detail = this.data._unitDetail;
    const boot = this.data.bootOptimization ?? {};
    const kTune = this.data.kernelTuning ?? {};
    const pareto = boot.compressionPareto ?? {};

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-sys-refresh>${escapeHtml(t('sysRefresh'))}</button>
        ${actionButton(t('sysCommitEtc'), 'commit-etc')}
        ${actionButton(t('sysApplyDracut'), 'apply-dracut')}
        ${actionButton(t('sysRegenInitrd'), 'regen-initrd')}
        ${actionButton(t('sysKconfigTune'), 'kconfig-tune')}
      </div>
      ${section(t('sysBootOptTitle'), `
        <p class="monitor-hint">${escapeHtml(boot.hardware?.rootFs ?? '—')} · NVMe ${boot.hardware?.hasNvme ? t('intelActive') : t('intelInactive')} · laptop ${boot.hardware?.isLaptop ? t('intelActive') : t('intelInactive')}</p>
        <p class="monitor-hint">${escapeHtml(t('sysOmitModules'))}: ${boot.omitModules?.length ?? 0} · est. −${boot.estimatedInitrdSavingsSec?.toFixed?.(1) ?? '—'}s initrd</p>
        <p class="monitor-hint">${escapeHtml(boot.hostonly?.recommendation ?? '')} — ${escapeHtml(boot.hostonly?.reason ?? '')}</p>
        <p class="monitor-hint">${escapeHtml(boot.hostonly?.fallbackNote ?? '')}</p>
        <p class="monitor-hint">${escapeHtml(t('sysInitrd'))}: ${boot.initrd?.sizeMb?.toFixed?.(1) ?? '—'} MiB · ${boot.initrd?.initrdPath ?? '—'}</p>
        <p class="monitor-hint">${escapeHtml(t('sysMicrocode'))}: ${boot.microcode?.ok ? t('intelActive') : t('intelInactive')} · rev ${boot.microcode?.loadedRevision ?? '—'}</p>
        ${(boot.microcode?.issues ?? []).map(i => `<p class="monitor-hint">${escapeHtml(i)}</p>`).join('')}
        <p class="monitor-hint">${escapeHtml(t('sysCompression'))}: ${pareto.recommended?.label ?? '—'} (${escapeHtml(pareto.note ?? '')})</p>
        ${(pareto.points ?? []).map(p => `<p class="monitor-hint">${escapeHtml(p.label)}: ${p.sizeMb?.toFixed?.(0)} MiB · ~${p.decompressSec?.toFixed?.(2)}s decompress</p>`).join('')}
        <pre class="monitor-hint">${escapeHtml((boot.optimizedConf ?? '').slice(0, 500))}</pre>`)}
      ${section(t('sysKernelTuneTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysPreempt'))}: ${escapeHtml(kTune.config?.preemption?.label ?? 'unknown')} → ${escapeHtml(kTune.config?.recommended?.label ?? '')}</p>
        <p class="monitor-hint">${escapeHtml(kTune.config?.preemptDiff?.note ?? '')}</p>
        <p class="monitor-hint">${escapeHtml(t('sysAudioPreempt'))}: ${escapeHtml(kTune.config?.audioDiff?.target ?? 'rt')}</p>
        <div class="services-list">${(kTune.schedulers ?? []).map(s => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(s.key)}</span>
            <span class="item-description">${s.current ?? '—'} (default ${s.default}) · ${escapeHtml(s.note ?? '')}</span>
            ${actionButton(t('sysSchedReset'), 'sched-default', `data-sched-key="${escapeHtml(s.key)}" data-sched-default="${s.default}"`)}
          </div>`).join('')}</div>
        <p class="monitor-hint">${escapeHtml(t('sysKconfigNext'))}: ${escapeHtml(kTune.kconfigTune?.plan?.next?.key ?? '—')}</p>
        <p class="monitor-hint">${escapeHtml(kTune.kconfigTune?.note ?? '')}</p>`)}
      ${section(t('sysPackageTitle'), `
        <p class="monitor-hint">${pkg.packageCount ?? 0} ${escapeHtml(t('sysPackagesPending'))} · Δboot ~${pkg.estimatedBootDeltaSec?.toFixed?.(1) ?? '—'}s</p>
        ${(pkg.warnings ?? []).map(w => `<p class="monitor-hint">${escapeHtml(w)}</p>`).join('')}
        ${(pkg.kernelUpdates ?? []).slice(0, 3).map(k => `<p class="monitor-hint">kernel: ${escapeHtml(k.name)} → ${escapeHtml(k.pending)}</p>`).join('')}`)}
      ${section(t('sysSecurityTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysUnsafeCount'))}: ${this.data.systemd?.security?.unsafeCount ?? 0} · MAC: ${escapeHtml(mac.mac?.mac ?? 'none')}</p>
        <p class="monitor-hint">${escapeHtml(mac.hardeningNote ?? '')}</p>
        <div class="services-list">${security.slice(0, 10).map(s => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(s.unit)}</span>
            <span class="item-description">exposure ${s.exposure} · ${escapeHtml(s.predicate)}</span>
            ${actionButton(t('sysInspect'), 'inspect-unit', `data-unit="${escapeHtml(s.unit)}"`)}
            ${actionButton(t('sysHarden'), 'harden', `data-unit="${escapeHtml(s.unit)}"`)}
          </div>`).join('') || `<p>${escapeHtml(t('sysNoSecurity'))}</p>`}
        </div>
        ${detail?.available ? `<pre class="monitor-hint">${escapeHtml((detail.hardeningPreview ?? '').slice(0, 600))}</pre>` : ''}`)}
      ${section(t('sysTimersTitle'), `
        <p class="monitor-hint">${timers.length} timers · ${timerOpt.collisions?.length ?? 0} ${escapeHtml(t('sysCollisions'))}</p>
        ${(timerOpt.collisions ?? []).slice(0, 3).map(c => `<p class="monitor-hint">${escapeHtml(c.slot)}: ${escapeHtml(c.units.join(', '))}</p>`).join('')}`)}
      ${section(t('sysCronTitle'), `
        <div class="services-list">${cron.slice(0, 8).map(c => `
          <div class="service-item">
            <span class="item-name">${escapeHtml(c.schedule)}</span>
            <span class="item-description">${escapeHtml(c.command.slice(0, 80))}</span>
            ${actionButton(t('sysMigrate'), 'migrate-cron', `data-cron-id="${escapeHtml(c.id)}"`)}
          </div>`).join('') || `<p>${escapeHtml(t('sysNoCron'))}</p>`}
        </div>`)}
      ${section(t('sysConfigTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysEtcRepo'))}: ${escapeHtml(config.repoDir ?? '—')}</p>
        <p class="monitor-hint">sysctl conflicts: ${config.sysctl?.conflicts?.length ?? 0} · initramfs: ${escapeHtml(config.initramfs?.backend ?? '—')}</p>
        ${(config.initramfs?.suggestions ?? []).slice(0, 3).map(s => `<p class="monitor-hint">→ ${escapeHtml(s.key)}: ${escapeHtml(s.reason)}</p>`).join('')}`)}
      ${section(t('sysKernelTitle'), this.renderKernelParams())}
      ${section(t('sysDesktopTitle'), `
        <p class="monitor-hint">${escapeHtml(t('sysAutostart'))}: ${desktop.autostart?.enabledCount ?? 0} enabled · ${escapeHtml(desktop.wayland?.desktop ?? '')} / ${escapeHtml(desktop.wayland?.sessionType ?? '')}</p>
        <p class="monitor-hint">Flatpak background: ${desktop.flatpak?.count ?? 0}</p>
        ${(desktop.wayland?.tunables ?? []).slice(0, 4).map(w => `<p class="monitor-hint">${escapeHtml(w.key)}: ${escapeHtml(w.description)}</p>`).join('')}`)}
    `;
    this.root.setAttribute('aria-busy', 'false');
  }
}