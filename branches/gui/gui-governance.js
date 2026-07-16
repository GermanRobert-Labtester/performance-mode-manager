// Process governance: impact ranker, cgroup limits, Flatpak, reports, snapshots.
import { escapeHtml, loadingState, programName } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-gov-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

export class GovernanceView {
  constructor({
    getGovernanceSnapshot,
    setCgroupLimits,
    removeCgroupLimits,
    generateHealthReport,
    listConfigSnapshots,
    rollbackConfigSnapshot,
    runBenchmark,
    notify,
  }) {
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

  mount() {
    this.root = document.getElementById('governance-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      const slider = e.target.closest('[data-gov-slider]');
      if (!slider) return;
      const out = this.root.querySelector(`[data-gov-slider-value="${slider.dataset.govSlider}"]`);
      if (out) out.textContent = slider.value;
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.snapshots = [];
    this.selectedPid = null;
    this.busy = false;
  }

  async onClick(e) {
    if (e.target.closest('[data-gov-refresh]')) {
      await this.refresh().catch(err => logWarn('Governance refresh failed:', err));
      return;
    }
    const select = e.target.closest('[data-gov-select-pid]');
    if (select) {
      this.selectedPid = Number.parseInt(select.dataset.govSelectPid, 10);
      this.render();
      return;
    }
    if (this.busy) return;
    const btn = e.target.closest('[data-gov-action]');
    if (!btn) return;
    const action = btn.dataset.govAction;
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      if (action === 'apply-limits') {
        const pid = this.selectedPid;
        const cpu = Number(this.root.querySelector('[data-gov-slider="cpu"]')?.value ?? 0);
        const mem = Number(this.root.querySelector('[data-gov-slider="mem"]')?.value ?? 0);
        const result = await this.setCgroupLimits({ pid, cpuCores: cpu, memoryMb: mem });
        this.notify?.(result?.success ? t('govLimitApplied') : (result?.error || t('govActionFailed')), result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'clear-limits') {
        const result = await this.removeCgroupLimits?.({ pid: this.selectedPid });
        this.notify?.(result?.success ? t('govLimitCleared') : (result?.error || t('govActionFailed')), result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'health-report') {
        const report = await this.generateHealthReport();
        if (report?.markdown) {
          await navigator.clipboard?.writeText?.(report.markdown).catch(() => {});
          this.notify?.(t('govReportCopied'), 'success');
        }
      } else if (action === 'benchmark') {
        const result = await this.runBenchmark();
        this.notify?.(result?.available
          ? `${t('govBenchmarkDone')}: ${result.score?.toFixed?.(0) ?? '—'} ops/s`
          : (result?.note || t('govBenchmarkUnavailable')), result?.available ? 'success' : 'warning');
      } else if (action === 'rollback') {
        const id = btn.dataset.snapshotId;
        const result = await this.rollbackConfigSnapshot(id);
        this.notify?.(result?.success ? t('govRollbackDone') : (result?.error || t('govActionFailed')), result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      }
    } catch (error) {
      logWarn('Governance action failed:', error);
      this.notify?.(t('govActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('govSampling'), { skeleton: true });
    try {
      const [data, snapshots] = await Promise.all([
        this.getGovernanceSnapshot(),
        this.listConfigSnapshots(),
      ]);
      this.data = data;
      this.snapshots = snapshots;
      if (this.selectedPid && data?.processes?.ranked) {
        const stillExists = data.processes.ranked.some(p => p.pid === this.selectedPid);
        if (!stillExists) {
          this.selectedPid = data.processes.ranked[0]?.pid ?? null;
        }
      } else if (!this.selectedPid && data?.processes?.ranked?.[0]?.pid) {
        this.selectedPid = data.processes.ranked[0].pid;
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

  renderLimitControls() {
    const selected = (this.data?.processes?.ranked ?? []).find(p => p.pid === this.selectedPid);
    if (!selected) return '';
    return `
      <div class="gov-limit-panel">
        <h4>${escapeHtml(t('govCgroupLimits'))}: ${escapeHtml(programName(selected.name))} (pid ${selected.pid})</h4>
        <label>${escapeHtml(t('govCpuCores'))}
          <input type="range" min="0.5" max="8" step="0.5" value="2" data-gov-slider="cpu" />
          <span data-gov-slider-value="cpu">2</span>
        </label>
        <label>${escapeHtml(t('govMemoryMb'))}
          <input type="range" min="512" max="16384" step="512" value="4096" data-gov-slider="mem" />
          <span data-gov-slider-value="mem">4096</span> MB
        </label>
        ${actionButton(t('govApplyLimits'), 'apply-limits')}
        ${actionButton(t('govClearLimit'), 'clear-limits')}
      </div>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const processes = (this.data.processes?.ranked ?? []).slice(0, 15).map(proc => `
      <div class="service-item">
        <button type="button" class="action-btn" data-gov-select-pid="${proc.pid}">
          ${escapeHtml(programName(proc.name))}
        </button>
        <span class="item-description">
          pid ${proc.pid} · impact ${proc.impactScore?.toFixed?.(1) ?? '—'}
          · cpu ${proc.cpu?.toFixed?.(1) ?? '—'}% · ${formatBytes(proc.rssBytes ?? proc.rss)}
          ${proc.hiddenTax ? ` · ${escapeHtml(t('govHiddenTax'))}` : ''}
        </span>
      </div>`).join('');

    const flatpak = (this.data.flatpak?.running ?? []).slice(0, 8).map(app => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(app.appId)}</span>
        <span class="item-description">${formatBytes(app.memoryBytes)} · impact ${app.impactScore?.toFixed?.(1) ?? '—'}</span>
      </div>`).join('');

    const audit = this.data.security?.audit;
    const selinux = this.data.security?.selinux;
    const snapshots = (this.snapshots ?? []).slice(0, 5).map(snap => `
      <div class="service-item">
        <span class="item-name">${new Date(snap.capturedAt).toLocaleString()}</span>
        <span class="item-description">${escapeHtml(snap.label ?? snap.id)}</span>
        ${actionButton(t('govRollback'), 'rollback', `data-snapshot-id="${escapeHtml(snap.id)}"`)}
      </div>`).join('');

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-gov-refresh>${escapeHtml(t('govRefresh'))}</button>
        ${actionButton(t('govHealthReport'), 'health-report')}
        ${actionButton(t('govRunBenchmark'), 'benchmark')}
      </div>
      <section class="intel-section"><h3>${escapeHtml(t('govImpactTitle'))}</h3>
        <div class="services-list">${processes || `<p>${escapeHtml(t('govNoProcesses'))}</p>`}</div>
        ${this.renderLimitControls()}
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govFlatpakTitle'))}</h3>
        <div class="services-list">${flatpak || `<p>${escapeHtml(t('govNoFlatpak'))}</p>`}</div>
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govSecurityTitle'))}</h3>
        <p class="monitor-hint">auditd: ${audit?.active ? t('intelActive') : t('intelInactive')}${audit?.cpuPercent != null ? ` · ${audit.cpuPercent.toFixed(1)}% CPU` : ''}</p>
        <p class="monitor-hint">SELinux: ${escapeHtml(selinux?.mode ?? '—')} · ${selinux?.denialsPerHour?.toFixed?.(0) ?? '0'} denials/h</p>
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govSnapshotsTitle'))}</h3>
        <div class="services-list">${snapshots || `<p>${escapeHtml(t('govNoSnapshots'))}</p>`}</div>
      </section>`;
    this.root.setAttribute('aria-busy', 'false');
  }
}