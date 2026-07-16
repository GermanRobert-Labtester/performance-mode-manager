// GUI: Linux V5 — 240 net-new features across 24 subsystems.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SUBSYSTEM_ORDER = [
  'lvm-dm', 'netfs', 'dbus-polkit', 'keyrings', 'smartcard', 'bluetooth', 'usb',
  'hid-input', 'camera-v4l2', 'graphics', 'desktop-xdg', 'fonts-a11y', 'gaming',
  'remote-desktop', 'pcie-cxl', 'ras-edac', 'crypto-policy', 'supply-chain',
  'kernel-lifecycle', 'process-ipc', 'firewall-overlay', 'removable-media',
  'fs-fuse', 'android-mobile',
];

const SUBSYSTEM_LABELS = Object.freeze({
  'lvm-dm': 'LVM & Device-Mapper',
  netfs: 'Network Filesystems',
  'dbus-polkit': 'D-Bus & Polkit',
  keyrings: 'Kernel Keyrings',
  smartcard: 'Smart Cards & FIDO2',
  bluetooth: 'Bluetooth & BLE',
  usb: 'USB Topology & Type-C',
  'hid-input': 'HID Input & Controllers',
  'camera-v4l2': 'Camera & V4L2',
  graphics: 'Graphics & Video Acceleration',
  'desktop-xdg': 'Desktop XDG & Portals',
  'fonts-a11y': 'Fonts, Color & A11y',
  gaming: 'Gaming, Wine & Proton',
  'remote-desktop': 'Remote Desktop',
  'pcie-cxl': 'PCIe, IOMMU & CXL',
  'ras-edac': 'Hardware RAS & EDAC',
  'crypto-policy': 'Crypto Policy',
  'supply-chain': 'Software Supply Chain',
  'kernel-lifecycle': 'Kernel Lifecycle',
  'process-ipc': 'Process Resources & IPC',
  'firewall-overlay': 'Firewall, NAT & Overlay',
  'removable-media': 'Removable Media',
  'fs-fuse': 'Filesystem & FUSE',
  'android-mobile': 'Android & Mobile',
});

const SYNTH_LABELS = Object.freeze({
  storage: 'Storage posture',
  trust: 'Trust posture',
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

export class LinuxV5View {
  constructor({ getLinuxV5Snapshot, explainLinuxV5, notify }) {
    this.getLinuxV5Snapshot = getLinuxV5Snapshot;
    this.explainLinuxV5 = explainLinuxV5;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filter = '';
    this.listeners = null;
    this.busy = false;
    this.explainSummary = '';
  }

  mount() {
    this.root = document.getElementById('linux-v5-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      if (e.target.matches('[data-lv5-filter]')) {
        this.filter = e.target.value.trim().toLowerCase();
        this.updateFeatureListOnly();
      }
    }, { signal: this.listeners.signal });
    this.root.addEventListener('submit', (e) => {
      if (e.target.matches('[data-lv5-explain-form]')) {
        e.preventDefault();
        this.runExplain().catch(err => logWarn('Linux V5 explain failed:', err));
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
    if (e.target.closest('[data-lv5-refresh]')) {
      await this.refresh().catch(err => logWarn('Linux V5 refresh failed:', err));
      return;
    }
    if (e.target.closest('[data-lv5-explain]')) {
      await this.runExplain().catch(err => logWarn('Linux V5 explain failed:', err));
    }
  }

  async runExplain() {
    if (this.busy) return;
    const input = this.root?.querySelector('[data-lv5-query]');
    const query = input?.value?.trim();
    if (!query) {
      this.notify?.(t('linuxV5QueryRequired'), 'warning');
      return;
    }
    const btn = this.root?.querySelector('[data-lv5-explain]');
    this.busy = true;
    btn?.setAttribute('aria-busy', 'true');
    btn?.setAttribute('disabled', 'true');
    try {
      const res = await this.explainLinuxV5(query);
      if (res.success) {
        this.explainSummary = res.summary ?? t('linuxV5ExplainDone');
        this.notify?.(this.explainSummary.slice(0, 240), 'info');
      } else {
        this.explainSummary = res.error ?? t('linuxV5ExplainFailed');
        this.notify?.(this.explainSummary, 'error');
      }
      this.renderExplainStatus();
    } finally {
      this.busy = false;
      btn?.removeAttribute('aria-busy');
      btn?.removeAttribute('disabled');
    }
  }

  renderExplainStatus() {
    const el = this.root?.querySelector('[data-lv5-explain-status]');
    if (!el) return;
    el.textContent = this.explainSummary || '';
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('linuxV5Loading'), { skeleton: true });
    try {
      this.data = await this.getLinuxV5Snapshot(null);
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
    for (const list of groups.values()) list.sort((a, b) => a.id - b.id);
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
      const show = preferred.slice(0, 8);
      const more = preferred.length > show.length
        ? `<p class="monitor-hint">Showing ${show.length} of ${preferred.length}</p>`
        : '';
      return section(humanizeSubsystem(sub), show.map(r => this.renderFeature(r)).join('') + more);
    }).filter(Boolean).join('');
  }

  updateFeatureListOnly() {
    const host = this.root?.querySelector('[data-lv5-feature-list]');
    if (!host || !this.data) return;
    host.innerHTML = this.buildSubsystemHtml(this.groupFeatures())
      || `<p>${escapeHtml(t('linuxV5NoMatches'))}</p>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const groups = this.groupFeatures();
    const cat = this.data.catalog ?? {};
    const impl = cat.implemented ?? Object.keys(this.data.features ?? {}).length;
    const total = cat.total ?? 240;
    const health = this.data.crossSubsystem?.health;
    const score = health?.score ?? '—';

    const synth = ['storage', 'trust']
      .map(key => {
        const block = this.data.crossSubsystem?.[key];
        if (!block?.narrative) return '';
        return `<div class="service-item ${statusClass(block.status)}"><strong>${escapeHtml(SYNTH_LABELS[key] ?? key)}</strong>
          <p>${escapeHtml(block.narrative)}</p></div>`;
      }).join('');

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-lv5-refresh>${escapeHtml(t('linuxV5Refresh'))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV5Filter'))}</span>
          <input type="search" data-lv5-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t('linuxV5FilterHint'))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t('linuxV5Catalog', { implemented: String(impl), total: String(total) }))}</p>
      <p class="monitor-hint">${escapeHtml(t('linuxV5HealthScore', { score: String(score) }))}</p>
      ${synth ? section(t('linuxV5Synthesis'), synth) : ''}
      <form class="monitor-controls" data-lv5-explain-form>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV5Ask'))}</span>
          <input type="text" data-lv5-query placeholder="${escapeHtml(t('linuxV5AskHint'))}">
        </label>
        <button type="submit" class="action-btn" data-lv5-explain>${escapeHtml(t('linuxV5Explain'))}</button>
      </form>
      <div role="status" data-lv5-explain-status class="monitor-hint">${escapeHtml(this.explainSummary || '')}</div>
      <div data-lv5-feature-list>
        ${this.buildSubsystemHtml(groups) || `<p>${escapeHtml(t('linuxV5NoMatches'))}</p>`}
      </div>
    `;
  }
}

export default LinuxV5View;
