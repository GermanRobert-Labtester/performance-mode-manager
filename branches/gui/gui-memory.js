// OOM score dashboard, timeline, swappiness and min_free_kbytes tuning.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { RISK_LEVELS } from '../shared/ui/risk-levels.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function bandClass(band) {
  if (band === 'critical' || band === 'elevated') return 'severity-critical';
  if (band === 'protected' || band === 'immune') return 'severity-ok';
  return '';
}

export class MemoryView {
  constructor({
    getMemoryManagementSnapshot,
    applyProcessOomAdj,
    applyOomProtection,
    applyRecommendedSwappiness,
    applyMinFreeKbytes,
    authenticateFresh,
    notify,
  }) {
    this.getMemoryManagementSnapshot = getMemoryManagementSnapshot;
    this.applyProcessOomAdj = applyProcessOomAdj;
    this.applyOomProtection = applyOomProtection;
    this.applyRecommendedSwappiness = applyRecommendedSwappiness;
    this.applyMinFreeKbytes = applyMinFreeKbytes;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('memory-content');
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
    if (e.target.closest('[data-mem-refresh]')) {
      await this.refresh().catch(err => logWarn('Memory refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = e.target.closest('[data-mem-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const action = el.dataset.memAction;
      let result;
      if (['swappiness', 'minfree', 'oom-service'].includes(action)) {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('memAuthFailed'), 'warning'); return; }
      }
      if (action === 'protect-pid') {
        result = await this.applyProcessOomAdj(Number(el.dataset.pid), Number(el.dataset.adj));
      } else if (action === 'oom-service') {
        result = await this.applyOomProtection(el.dataset.service, el.dataset.level);
      } else if (action === 'swappiness') {
        result = await this.applyRecommendedSwappiness(Number(el.dataset.value));
      } else if (action === 'minfree') {
        result = await this.applyMinFreeKbytes(Number(el.dataset.value));
      }
      if (result?.success) {
        this.notify?.(t('memActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.notify?.(result?.error ?? t('memActionFailed'), 'error');
      }
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.innerHTML = loadingState(t('memLoading'));
    try {
      this.data = await this.getMemoryManagementSnapshot();
      this.render();
    } catch (error) {
      this.root.innerHTML = `<p class="severity-critical">${escapeHtml(error?.message ?? String(error))}</p>`;
    }
  }

  render() {
    const mem = this.data?.memory;
    if (!mem) {
      this.root.innerHTML = `<p>${escapeHtml(t('memUnavailable'))}</p>`;
      return;
    }
    const rows = (mem.oomDashboard?.topKillCandidates ?? []).slice(0, 20).map(r => {
      const riskId = r.band === 'critical' || r.band === 'elevated' ? 'high' : r.band === 'protected' ? 'low' : 'medium';
      const risk = RISK_LEVELS[riskId]?.label ?? '';
      return `<tr class="${bandClass(r.band)}">
        <td>${r.oomScore ?? '—'}</td>
        <td>${escapeHtml(r.comm ?? '')}</td>
        <td>${r.pid}</td>
        <td>${r.rssMb ?? '—'} MB</td>
        <td>${escapeHtml(r.bandLabel ?? r.band)} ${escapeHtml(risk)}</td>
        <td><button type="button" class="action-btn" data-mem-action="protect-pid" data-pid="${r.pid}" data-adj="-500">${escapeHtml(t('memProtect'))}</button></td>
      </tr>`;
    }).join('');
    const oomEvents = (mem.oomTimeline?.victims ?? []).slice(0, 5).map(v =>
      `<li>${escapeHtml(v.comm ?? '?')} PID ${v.pid ?? '—'} ${v.anonRssKb ? `${Math.round(v.anonRssKb / 1024)} MB` : ''}</li>`
    ).join('');
    const parts = [
      section(t('memOomDashboard'), `
        <table class="data-table"><thead><tr><th>Score</th><th>Process</th><th>PID</th><th>RSS</th><th>Risk</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6">${escapeHtml(t('memNone'))}</td></tr>`}</tbody></table>
      `),
      section(t('memOomTimeline'), `<ul>${oomEvents || `<li>${escapeHtml(t('memNone'))}</li>`}</ul>`),
      section(t('memTuning'), `
        <p>swappiness: ${mem.swappiness?.current ?? '—'} → ${mem.swappiness?.recommended ?? '—'} (${escapeHtml(mem.swappiness?.workload ?? '')})</p>
        <p>min_free_kbytes: ${mem.minFree?.current ?? '—'} (rec ${mem.minFree?.recommended ?? '—'}) — ${escapeHtml(mem.minFree?.message ?? '')}</p>
        <p>THP: ${escapeHtml(mem.thp?.hint ?? '')}</p>
        <div class="action-row">
          ${mem.swappiness?.shouldChange ? `<button type="button" class="action-btn" data-mem-action="swappiness" data-value="${mem.swappiness.recommended}">${escapeHtml(t('memApplySwappiness'))}</button>` : ''}
          ${mem.minFree?.recommended && !mem.minFree?.safe ? `<button type="button" class="action-btn" data-mem-action="minfree" data-value="${mem.minFree.recommended}">${escapeHtml(t('memApplyMinFree'))}</button>` : ''}
          <button type="button" class="action-btn" data-mem-action="oom-service" data-service="pipewire" data-level="hard">${escapeHtml(t('memProtectPipewire'))}</button>
        </div>
      `),
      `<button type="button" class="action-btn" data-mem-refresh>${escapeHtml(t('refresh'))}</button>`,
    ];
    this.root.innerHTML = parts.join('');
  }
}