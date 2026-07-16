// GUI: Linux V3 — 204-feature architecture, containers, DNS, kernel modules, cross-subsystem synthesis.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SUBSYSTEM_ORDER = [
  'architecture', 'container-oci', 'dns', 'kernel-modules', 'memory-compression',
  'cgroup-governance', 'power-deep', 'luks-tpm', 'homed-user', 'xdp-ebpf',
  'filesystem-deep', 'hardware-driver', 'backup-recovery', 'developer-toolchain',
  'qol-enhancements', 'emerging-forward', 'cross-subsystem-v3',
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

export class LinuxV3View {
  constructor({ getLinuxV3Snapshot, explainLinuxV3, notify }) {
    this.getLinuxV3Snapshot = getLinuxV3Snapshot;
    this.explainLinuxV3 = explainLinuxV3;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filter = '';
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('linux-v3-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      if (e.target.matches('[data-lv3-filter]')) {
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
    if (e.target.closest('[data-lv3-refresh]')) {
      await this.refresh().catch(err => logWarn('Linux V3 refresh failed:', err));
      return;
    }
    if (e.target.closest('[data-lv3-explain]')) {
      const input = this.root?.querySelector('[data-lv3-query]');
      const query = input?.value?.trim();
      if (!query) {
        this.notify?.(t('linuxV3QueryRequired'), 'warning');
        return;
      }
      this.busy = true;
      try {
        const res = await this.explainLinuxV3(query);
        if (res.success) this.notify?.(res.summary?.slice(0, 240) ?? t('linuxV3ExplainDone'), 'info');
        else this.notify?.(res.error ?? t('linuxV3ExplainFailed'), 'error');
      } finally {
        this.busy = false;
      }
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('linuxV3Loading'), { skeleton: true });
    try {
      // Filter is client-side only — never send UI filter text as a backend query.
      this.data = await this.getLinuxV3Snapshot(null);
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

  renderHealthBanner() {
    const health = this.data?.crossSubsystem?.health;
    const aggregate = this.data?.crossSubsystem?.aggregate;
    const score = health?.score ?? aggregate?.score;
    if (score == null) {
      const mem = this.data?.features?.[200] ?? this.data?.crossSubsystem?.features?.[200];
      if (!mem?.data?.score) return '';
      return `<div class="monitor-hint ${statusClass(mem.status)}">
        ${escapeHtml(t('linuxV3HealthScore', { score: String(mem.data.score) }))}
        ${escapeHtml(mem.narrative ?? '')}
      </div>`;
    }
    const level = health?.level ?? aggregate?.level ?? 'ok';
    return `<div class="monitor-hint ${statusClass(level)}">
      ${escapeHtml(t('linuxV3HealthScore', { score: String(score) }))}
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
    const total = catalog.total ?? 204;

    const subsystemBlocks = SUBSYSTEM_ORDER.map(sub => {
      const rows = groups.get(sub) ?? [];
      if (!rows.length) return '';
      const visible = rows.map(r => this.renderFeatureRow(r)).filter(Boolean).join('');
      if (!visible) return '';
      return section(sub.replace(/-/g, ' '), `<div class="services-list">${visible}</div>`);
    }).filter(Boolean).join('');

    const incident = this.data?.crossSubsystem?.features?.[202]?.narrative
      ?? this.data?.features?.[202]?.narrative;

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-lv3-refresh>${escapeHtml(t('linuxV3Refresh'))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV3Filter'))}</span>
          <input type="search" data-lv3-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t('linuxV3FilterHint'))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t('linuxV3Catalog', { implemented: String(impl), total: String(total) }))}</p>
      ${this.renderHealthBanner()}
      ${incident ? `<p class="monitor-hint">${escapeHtml(incident)}</p>` : ''}
      <div class="monitor-controls">
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV3Ask'))}</span>
          <input type="text" data-lv3-query placeholder="${escapeHtml(t('linuxV3AskHint'))}">
        </label>
        <button type="button" class="action-btn" data-lv3-explain>${escapeHtml(t('linuxV3Explain'))}</button>
      </div>
      ${subsystemBlocks || `<p>${escapeHtml(t('linuxV3NoMatches'))}</p>`}
    `;
  }
}