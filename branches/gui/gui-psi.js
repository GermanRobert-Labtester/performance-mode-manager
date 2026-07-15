// PSI dashboard: sparklines, slices, Flatpak/cgroup breakdown, triggers, remediation.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { renderSparkline } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { buildSparklineSeries } from '../shared/monitoring/psi-intelligence.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function badge(level) {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

function btn(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-psi-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

function psiLevelToSeverity(level) {
  if (level === 'critical') return 'critical';
  if (level === 'warning') return 'warning';
  return 'healthy';
}

export class PsiView {
  constructor({
    getPsiSnapshot,
    savePsiTriggers,
    updatePsiBaseline,
    applyPsiRemediation,
    authenticateFresh,
    notify,
  }) {
    this.getPsiSnapshot = getPsiSnapshot;
    this.savePsiTriggers = savePsiTriggers;
    this.updatePsiBaseline = updatePsiBaseline;
    this.applyPsiRemediation = applyPsiRemediation;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('psi-content');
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
    if (e.target.closest('[data-psi-refresh]')) {
      await this.refresh().catch(err => logWarn('PSI refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = e.target.closest('[data-psi-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const action = el.dataset.psiAction;
      let result;
      if (action === 'baseline') {
        result = await this.updatePsiBaseline();
        if (result?.success !== false) this.notify?.(t('psiBaselineUpdated'), 'success');
        await this.refresh();
      } else if (action === 'remediate') {
        const remediation = el.dataset.remediation;
        const needsAuth = ['drop_caches', 'zram_compact'].includes(remediation);
        const auth = needsAuth ? await this.authenticateFresh() : { ok: true };
        if (!auth?.ok) { this.notify?.(t('psiAuthFailed'), 'warning'); return; }
        result = await this.applyPsiRemediation(remediation);
        if (result?.success) this.notify?.(t('psiRemediationOk'), 'success');
        else this.notify?.(result?.error || t('psiActionFailed'), 'error');
      } else if (action === 'toggle-trigger') {
        const id = el.dataset.id;
        const triggers = (this.data?.triggers ?? []).map(tr => (
          tr.id === id ? { ...tr, enabled: !tr.enabled } : tr
        ));
        result = await this.savePsiTriggers(triggers);
        if (result?.success) await this.refresh();
      }
    } catch (error) {
      logWarn('PSI action failed:', error);
      this.notify?.(t('psiActionFailed'), 'error');
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('psiSampling'));
    try {
      this.data = await this.getPsiSnapshot();
      this.render();
    } catch {
      this.root.innerHTML = `<p>${escapeHtml(t('psiFailed'))}</p><button type="button" class="action-btn" data-psi-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      this.root.removeAttribute('aria-busy');
    }
  }

  renderLiveDashboard() {
    const sys = this.data?.system;
    if (!sys) return '';
    const history = this.data?.history ?? [];
    const resources = ['cpu', 'memory', 'io'];
    const rows = resources.map(res => {
      const row = sys[res];
      const someSeries = buildSparklineSeries(history, res, 'some', 'avg10', 60);
      const fullSeries = buildSparklineSeries(history, res, 'full', 'avg10', 60);
      const sev = psiLevelToSeverity(row?.level);
      return `<li>${badge(sev)} <strong>${escapeHtml(res)}</strong>
        some avg10=${row?.some?.avg10?.toFixed?.(2) ?? '—'}%
        full avg10=${row?.full?.avg10?.toFixed?.(2) ?? '—'}%
        <div class="monitor-hint">some: <code>${escapeHtml(renderSparkline(someSeries, 40))}</code></div>
        <div class="monitor-hint">full: <code>${escapeHtml(renderSparkline(fullSeries, 40))}</code></div>
      </li>`;
    }).join('');
    const bottleneck = sys.bottleneck
      ? `<p>${badge('warning')} ${escapeHtml(t('psiBottleneck'))}: ${escapeHtml(sys.bottleneck)}</p>`
      : `<p>${badge('healthy')} ${escapeHtml(t('psiNominal'))}</p>`;
    return section(t('psiLiveTitle'), `<ul class="adv-list">${rows}</ul>${bottleneck}`);
  }

  renderSlices() {
    const slices = this.data?.slices ?? [];
    if (!slices.length) return '';
    const rows = slices.map(s => {
      const sev = psiLevelToSeverity(s.level);
      const mem = s.memory?.some?.avg10;
      return `<li>${badge(sev)} ${escapeHtml(s.label)} — mem some ${mem?.toFixed?.(2) ?? '—'}%</li>`;
    }).join('');
    return section(t('psiSlicesTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderFlatpak() {
    const apps = this.data?.flatpak ?? [];
    if (!apps.length) return section(t('psiFlatpakTitle'), `<p class="monitor-hint">${escapeHtml(t('psiFlatpakNone'))}</p>`);
    const rows = apps.slice(0, 10).map(a =>
      `<li>${badge(psiLevelToSeverity(a.level))} ${escapeHtml(a.appId ?? a.name)} — peak ${a.peakAvg10?.toFixed?.(2) ?? '—'}%</li>`
    ).join('');
    return section(t('psiFlatpakTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderCgroups() {
    const cg = this.data?.cgroups ?? [];
    if (!cg.length) return '';
    const rows = cg.slice(0, 10).map(c =>
      `<li>${badge(psiLevelToSeverity(c.level))} <code>${escapeHtml(c.name)}</code> ${c.peakAvg10?.toFixed?.(2) ?? '—'}%</li>`
    ).join('');
    return section(t('psiCgroupTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderAnomalies() {
    const anomalies = this.data?.anomalies ?? [];
    const advice = this.data?.triggerAdvice ?? [];
    if (!anomalies.length && !advice.length) {
      return section(t('psiBaselineTitle'), `
        <p class="monitor-hint">${escapeHtml(t('psiBaselineHint'))}</p>
        ${btn(t('psiUpdateBaseline'), 'baseline')}
      `);
    }
    const anomRows = anomalies.map(a =>
      `<li>${badge(a.severity)} ${a.resource} ${a.metric} ${a.current.toFixed(1)}% (p99 ${a.baselineP99.toFixed(1)}%)</li>`
    ).join('');
    const advRows = advice.slice(0, 4).map(r =>
      `<li>${r.resource} ${r.metric}: ${r.recommendedPct}% — ${escapeHtml(r.reason)}</li>`
    ).join('');
    return section(t('psiBaselineTitle'), `
      ${anomalies.length ? `<ul class="adv-list">${anomRows}</ul>` : ''}
      ${advice.length ? `<p>${escapeHtml(t('psiTriggerAdvice'))}</p><ul class="adv-list">${advRows}</ul>` : ''}
      ${btn(t('psiUpdateBaseline'), 'baseline')}
    `);
  }

  renderTriggers() {
    const triggers = this.data?.triggers ?? [];
    const rows = triggers.map(tr => {
      const state = tr.enabled ? badge('healthy') : badge('info');
      const toggle = btn(tr.enabled ? t('psiDisable') : t('psiEnable'), 'toggle-trigger', `data-id="${escapeHtml(tr.id)}"`);
      return `<li>${state} ${escapeHtml(tr.id)}: ${tr.resource} ${tr.metric} ≥${tr.thresholdPct}% → ${escapeHtml(tr.action)} ${toggle}</li>`;
    }).join('');
    const remediations = [
      btn(t('psiRemRenice'), 'remediate', 'data-remediation="renice_background"'),
      btn(t('psiRemIonice'), 'remediate', 'data-remediation="ionice_idle"'),
      btn(t('psiRemDropCache'), 'remediate', 'data-remediation="drop_caches"'),
      btn(t('psiRemOomd'), 'remediate', 'data-remediation="oomd_kill"'),
    ].join(' ');
    return section(t('psiTriggersTitle'), `
      <ul class="adv-list">${rows}</ul>
      <p>${escapeHtml(t('psiRemediation'))}</p>
      <div class="adv-workload-row">${remediations}</div>
    `);
  }

  renderCorrelation() {
    const events = this.data?.kernelCorrelation ?? [];
    const snaps = this.data?.snapshots ?? [];
    const evRows = events.slice(0, 6).map(e =>
      `<li>${badge('warning')} [${escapeHtml(e.kind)}] ${escapeHtml(e.message)}</li>`
    ).join('');
    const snapRows = snaps.slice(0, 3).map(s => {
      const top = s.topMemory?.[0];
      return `<li>${new Date(s.capturedAt).toLocaleString()} — top mem: ${escapeHtml(top?.name ?? '—')}</li>`;
    }).join('');
    return section(t('psiCorrelationTitle'), `
      ${events.length ? `<ul class="adv-list">${evRows}</ul>` : `<p class="monitor-hint">${escapeHtml(t('psiNoCorrelation'))}</p>`}
      ${snaps.length ? `<p>${escapeHtml(t('psiSnapshots'))}</p><ul class="adv-list">${snapRows}</ul>` : ''}
    `);
  }

  render() {
    if (!this.root || !this.data) return;
    this.root.innerHTML = `
      <div class="adv-toolbar"><button type="button" class="action-btn" data-psi-refresh>${escapeHtml(t('psiRefresh'))}</button></div>
      <p class="monitor-hint">${escapeHtml(this.data.note ?? '')}</p>
      ${this.renderLiveDashboard()}
      ${this.renderSlices()}
      ${this.renderFlatpak()}
      ${this.renderCgroups()}
      ${this.renderAnomalies()}
      ${this.renderTriggers()}
      ${this.renderCorrelation()}
    `;
  }
}