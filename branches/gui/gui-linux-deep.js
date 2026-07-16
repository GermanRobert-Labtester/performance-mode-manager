// GUI: Linux Deep — Second 150+ subsystem diagnostics (scheduling, PAM, SSH, quotas, …).
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SUBSYSTEM_ORDER = [
  'scheduling', 'tracing', 'pam-ssh', 'quota-coredump', 'qos-logging',
  'numa-io', 'cgroup-memory', 'network-package', 'hardening-shell', 'cross-subsystem',
];

function statusClass(status) {
  if (status === 'error' || status === 'critical') return 'severity-critical';
  if (status === 'warning') return 'severity-warning';
  if (status === 'ok' || status === 'healthy') return 'severity-ok';
  return '';
}

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

export class LinuxDeepView {
  constructor({ getLinuxDeepSnapshot, explainLinuxDeep, notify }) {
    this.getLinuxDeepSnapshot = getLinuxDeepSnapshot;
    this.explainLinuxDeep = explainLinuxDeep;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filter = '';
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('linux-deep-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      if (e.target.matches('[data-ld-filter]')) {
        this.filter = e.target.value.trim().toLowerCase();
        this.render();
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
    if (e.target.closest('[data-ld-refresh]')) {
      await this.refresh().catch(err => logWarn('Linux Deep refresh failed:', err));
      return;
    }
    if (e.target.closest('[data-ld-explain]')) {
      const input = this.root?.querySelector('[data-ld-query]');
      const query = input?.value?.trim();
      if (!query) {
        this.notify?.(t('linuxDeepQueryRequired'), 'warning');
        return;
      }
      this.busy = true;
      try {
        const res = await this.explainLinuxDeep(query);
        if (res.success) this.notify?.(res.summary?.slice(0, 240) ?? t('linuxDeepExplainDone'), 'info');
        else this.notify?.(res.error ?? t('linuxDeepExplainFailed'), 'error');
      } finally {
        this.busy = false;
      }
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('linuxDeepLoading'), { skeleton: true });
    try {
      // Filter is client-side only — never send UI filter text as a backend query.
      this.data = await this.getLinuxDeepSnapshot(null);
      this.render();
    } catch (error) {
      this.root.innerHTML = `<p class="severity-critical">${escapeHtml(error?.message ?? String(error))}</p>`;
    } finally {
      this.root?.setAttribute('aria-busy', 'false');
    }
  }

  groupFeatures() {
    const features = this.data?.features ?? {};
    const catalog = this.data?.catalog ?? {};
    const metaById = new Map((this.data?.featureMeta ?? []).map(m => [m.id, m]));
    const groups = new Map();
    for (const [id, feat] of Object.entries(features)) {
      const meta = metaById.get(Number(id));
      const subsystem = meta?.subsystem ?? feat.subsystem ?? 'other';
      if (!groups.has(subsystem)) groups.set(subsystem, []);
      groups.get(subsystem).push({ id: Number(id), ...feat });
    }
    for (const [, rows] of groups) {
      rows.sort((a, b) => a.id - b.id);
    }
    return { groups, catalog };
  }

  renderRiskBanner() {
    const risk = this.data?.crossSubsystem?.features?.[151]
      ?? this.data?.features?.[151];
    const score = risk?.data?.score ?? risk?.data?.riskScore;
    if (score == null) return '';
    const level = risk?.status ?? 'ok';
    return `<div class="monitor-hint ${statusClass(level)}">
      ${escapeHtml(t('linuxDeepRiskScore', { score: String(score) }))}
      ${escapeHtml(risk?.narrative ?? '')}
    </div>`;
  }

  renderFeatureRow(row) {
    if (this.filter) {
      const blob = `${row.narrative} ${JSON.stringify(row.data)}`.toLowerCase();
      if (!blob.includes(this.filter)) return '';
    }
    const recs = (row.recommendations ?? []).slice(0, 2)
      .map(r => `<li>${escapeHtml(String(r))}</li>`).join('');
    return `
      <div class="service-item" data-feature-id="${row.id}">
        <div class="service-item-header">
          <span class="item-name">#${row.id} <span class="${statusClass(row.status)}">${escapeHtml(row.status ?? 'unknown')}</span></span>
          <p class="item-description">${escapeHtml(row.narrative ?? '')}</p>
          ${recs ? `<ul class="monitor-hint">${recs}</ul>` : ''}
        </div>
      </div>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const { groups, catalog } = this.groupFeatures();
    const impl = catalog.implemented ?? this.data?.catalog?.implemented ?? '—';
    const total = catalog.total ?? 160;

    const subsystemBlocks = SUBSYSTEM_ORDER.map(sub => {
      const rows = groups.get(sub) ?? [];
      if (!rows.length) return '';
      const visible = rows.map(r => this.renderFeatureRow(r)).filter(Boolean).join('');
      if (!visible) return '';
      return section(sub.replace(/-/g, ' '), `<div class="services-list">${visible}</div>`);
    }).filter(Boolean).join('');

    const workload = this.data?.crossSubsystem?.features?.[155]?.narrative
      ?? this.data?.features?.[155]?.narrative;

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-ld-refresh>${escapeHtml(t('linuxDeepRefresh'))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxDeepFilter'))}</span>
          <input type="search" data-ld-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t('linuxDeepFilterHint'))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t('linuxDeepCatalog', { implemented: String(impl), total: String(total) }))}</p>
      ${this.renderRiskBanner()}
      ${workload ? `<p class="monitor-hint">${escapeHtml(workload)}</p>` : ''}
      <div class="monitor-controls">
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxDeepAsk'))}</span>
          <input type="text" data-ld-query placeholder="${escapeHtml(t('linuxDeepAskHint'))}">
        </label>
        <button type="button" class="action-btn" data-ld-explain>${escapeHtml(t('linuxDeepExplain'))}</button>
      </div>
      ${subsystemBlocks || `<p>${escapeHtml(t('linuxDeepNoMatches'))}</p>`}
    `;
  }
}