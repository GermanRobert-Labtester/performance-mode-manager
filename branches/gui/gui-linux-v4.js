// GUI: Linux V4 — Landlock, seccomp, immutable OS, PTP, TLS, networkd, fabrics, LSM, eBPF, app behaviour.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SUBSYSTEM_ORDER = [
  'landlock', 'seccomp', 'immutable-os', 'ptp', 'tls-lifecycle', 'networkd',
  'storage-fabrics', 'nic-offload', 'lsm-stacking', 'ebpf-platform', 'app-behaviour',
];

const SUBSYSTEM_LABELS = Object.freeze({
  landlock: 'Landlock sandboxing',
  seccomp: 'seccomp-BPF',
  'immutable-os': 'Immutable OS',
  ptp: 'PTP timing',
  'tls-lifecycle': 'TLS lifecycle',
  networkd: 'systemd-networkd',
  'storage-fabrics': 'Storage fabrics',
  'nic-offload': 'NIC offloads',
  'lsm-stacking': 'LSM stacking',
  'ebpf-platform': 'eBPF platform',
  'app-behaviour': 'App behaviour',
});

const SYNTH_LABELS = Object.freeze({
  sandbox: 'Sandbox posture',
  tls: 'TLS posture',
  timing: 'PTP posture',
  storage: 'Storage fabrics',
});

function statusClass(status) {
  if (status === 'error' || status === 'critical') return 'severity-critical';
  if (status === 'warning') return 'severity-warning';
  if (status === 'ok' || status === 'healthy') return 'severity-healthy';
  return '';
}

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function humanizeSubsystem(key) {
  return SUBSYSTEM_LABELS[key] ?? String(key).replace(/-/g, ' ');
}

export class LinuxV4View {
  constructor({ getLinuxV4Snapshot, explainLinuxV4, notify }) {
    this.getLinuxV4Snapshot = getLinuxV4Snapshot;
    this.explainLinuxV4 = explainLinuxV4;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filter = '';
    this.listeners = null;
    this.busy = false;
    this.explainSummary = '';
  }

  mount() {
    this.root = document.getElementById('linux-v4-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      if (e.target.matches('[data-lv4-filter]')) {
        this.filter = e.target.value.trim().toLowerCase();
        this.updateFeatureListOnly();
      }
    }, { signal: this.listeners.signal });
    this.root.addEventListener('submit', (e) => {
      if (e.target.matches('[data-lv4-explain-form]')) {
        e.preventDefault();
        this.runExplain().catch(err => logWarn('Linux V4 explain failed:', err));
      }
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(e) {
    if (e.target.closest('[data-lv4-refresh]')) {
      await this.refresh().catch(err => logWarn('Linux V4 refresh failed:', err));
      return;
    }
    if (e.target.closest('[data-lv4-explain]')) {
      await this.runExplain().catch(err => logWarn('Linux V4 explain failed:', err));
    }
  }

  async runExplain() {
    if (this.busy) return;
    const input = this.root?.querySelector('[data-lv4-query]');
    const query = input?.value?.trim();
    if (!query) {
      this.notify?.(t('linuxV4QueryRequired'), 'warning');
      return;
    }
    const btn = this.root?.querySelector('[data-lv4-explain]');
    this.busy = true;
    btn?.setAttribute('aria-busy', 'true');
    btn?.setAttribute('disabled', 'true');
    try {
      const res = await this.explainLinuxV4(query);
      if (res.success) {
        this.explainSummary = res.summary ?? t('linuxV4ExplainDone');
        this.notify?.(this.explainSummary.slice(0, 240), 'info');
        this.renderExplainStatus();
      } else {
        this.explainSummary = res.error ?? t('linuxV4ExplainFailed');
        this.notify?.(this.explainSummary, 'error');
        this.renderExplainStatus();
      }
    } finally {
      this.busy = false;
      btn?.removeAttribute('aria-busy');
      btn?.removeAttribute('disabled');
    }
  }

  renderExplainStatus() {
    const el = this.root?.querySelector('[data-lv4-explain-status]');
    if (!el) return;
    el.textContent = this.explainSummary || '';
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('linuxV4Loading'), { skeleton: true });
    try {
      // Filter is client-side only — never send UI filter text as a backend query.
      this.data = await this.getLinuxV4Snapshot(null);
      this.render();
    } catch (error) {
      this.root.innerHTML = loadingState(error?.message ?? String(error), { error: true });
    } finally {
      this.root?.setAttribute('aria-busy', 'false');
    }
  }

  groupFeatures() {
    const features = this.data?.features ?? {};
    const metaById = new Map((this.data?.featureMeta ?? []).map(m => [m.id, m]));
    const groups = new Map();
    for (const [id, feat] of Object.entries(features)) {
      const meta = metaById.get(Number(id));
      const subsystem = meta?.subsystem ?? feat.subsystem ?? 'other';
      if (!groups.has(subsystem)) groups.set(subsystem, []);
      groups.get(subsystem).push({ id: Number(id), title: meta?.title, ...feat });
    }
    for (const list of groups.values()) {
      list.sort((a, b) => a.id - b.id);
    }
    return groups;
  }

  matchesFilter(row) {
    if (!this.filter) return true;
    const blob = `${row.id} ${row.title ?? ''} ${row.narrative ?? ''} ${row.status ?? ''}`.toLowerCase();
    return blob.includes(this.filter);
  }

  renderFeature(row) {
    const cls = statusClass(row.status);
    const recs = (row.recommendations ?? []).slice(0, 2)
      .map(r => `<li>${escapeHtml(String(r))}</li>`).join('');
    return `<article class="service-item ${cls}">
      <header><h4>#${row.id} ${escapeHtml(row.title ?? '')}
        <span class="severity-label">${escapeHtml(row.status ?? '—')}</span>
      </h4></header>
      <p>${escapeHtml(row.narrative ?? '')}</p>
      ${recs ? `<ul>${recs}</ul>` : ''}
    </article>`;
  }

  buildSubsystemHtml(groups) {
    const order = [...SUBSYSTEM_ORDER, ...[...groups.keys()].filter(k => !SUBSYSTEM_ORDER.includes(k))];
    return order.map(sub => {
      const all = (groups.get(sub) ?? []).filter(r => this.matchesFilter(r));
      if (!all.length) return '';
      const notable = all.filter(r => r.status === 'warning' || r.status === 'error');
      const preferred = notable.length ? notable : all;
      const show = preferred.slice(0, 12);
      const more = preferred.length > show.length
        ? `<p class="monitor-hint">Showing ${show.length} of ${preferred.length}</p>`
        : '';
      const body = show.map(r => this.renderFeature(r)).join('') + more;
      return section(humanizeSubsystem(sub), body || `<p>${escapeHtml(t('linuxV4NoMatches'))}</p>`);
    }).filter(Boolean).join('');
  }

  updateFeatureListOnly() {
    const host = this.root?.querySelector('[data-lv4-feature-list]');
    if (!host || !this.data) return;
    const groups = this.groupFeatures();
    host.innerHTML = this.buildSubsystemHtml(groups) || `<p>${escapeHtml(t('linuxV4NoMatches'))}</p>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const groups = this.groupFeatures();
    const cat = this.data.catalog ?? {};
    const impl = cat.implemented ?? Object.keys(this.data.features ?? {}).length;
    const total = cat.total ?? 110;
    const health = this.data.crossSubsystem?.health;
    const score = health?.score ?? '—';

    const synth = ['sandbox', 'tls', 'timing', 'storage']
      .map(key => {
        const block = this.data.crossSubsystem?.[key];
        if (!block?.narrative) return '';
        return `<div class="service-item ${statusClass(block.status)}"><strong>${escapeHtml(SYNTH_LABELS[key] ?? key)}</strong>
          <p>${escapeHtml(block.narrative)}</p></div>`;
      }).join('');

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-lv4-refresh>${escapeHtml(t('linuxV4Refresh'))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV4Filter'))}</span>
          <input type="search" data-lv4-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t('linuxV4FilterHint'))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t('linuxV4Catalog', { implemented: String(impl), total: String(total) }))}</p>
      <p class="monitor-hint">${escapeHtml(t('linuxV4HealthScore', { score: String(score) }))}</p>
      ${synth ? section(t('linuxV4Synthesis'), synth) : ''}
      <form class="monitor-controls" data-lv4-explain-form>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV4Ask'))}</span>
          <input type="text" data-lv4-query placeholder="${escapeHtml(t('linuxV4AskHint'))}">
        </label>
        <button type="submit" class="action-btn" data-lv4-explain>${escapeHtml(t('linuxV4Explain'))}</button>
      </form>
      <div role="status" data-lv4-explain-status class="monitor-hint">${escapeHtml(this.explainSummary || '')}</div>
      <div data-lv4-feature-list>
        ${this.buildSubsystemHtml(groups) || `<p>${escapeHtml(t('linuxV4NoMatches'))}</p>`}
      </div>
    `;
  }
}

export default LinuxV4View;
