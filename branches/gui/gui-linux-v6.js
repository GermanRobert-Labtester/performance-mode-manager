// GUI: Linux V6 — 200 desktop/peripheral features across 20 subsystems.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SUBSYSTEM_ORDER = [
  'usb-mgmt', 'thunderbolt-usb4', 'bluetooth-desktop', 'libinput-input', 'tablets',
  'webcam', 'sensors-env', 'udev-rules', 'media-automount', 'logind-seats',
  'xdg-portals', 'clipboard', 'mime-defaults', 'notifications', 'a11y-desktop',
  'tokens-fido', 'secret-services', 'game-controllers', 'desktop-search', 'kiosk-classroom',
];

const SUBSYSTEM_LABELS = Object.freeze({
  'usb-mgmt': 'USB Device Management',
  'thunderbolt-usb4': 'Thunderbolt and USB4',
  'bluetooth-desktop': 'Bluetooth',
  'libinput-input': 'Input Devices and libinput',
  tablets: 'Graphics Tablets',
  webcam: 'Webcam and Video',
  'sensors-env': 'Sensors and Environment',
  'udev-rules': 'Udev and Device Rules',
  'media-automount': 'Removable Media',
  'logind-seats': 'Sessions, Seats, logind',
  'xdg-portals': 'XDG Portals',
  clipboard: 'Clipboard',
  'mime-defaults': 'MIME and Defaults',
  notifications: 'Notifications',
  'a11y-desktop': 'Accessibility',
  'tokens-fido': 'Smart Cards and FIDO2',
  'secret-services': 'Secret Services',
  'game-controllers': 'Gaming and Controllers',
  'desktop-search': 'Desktop Search',
  'kiosk-classroom': 'Kiosk and Classroom',
});

const SYNTH_LABELS = Object.freeze({
  peripherals: 'Peripheral posture',
  desktop: 'Desktop posture',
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

export class LinuxV6View {
  constructor({ getLinuxV6Snapshot, explainLinuxV6, notify }) {
    this.getLinuxV6Snapshot = getLinuxV6Snapshot;
    this.explainLinuxV6 = explainLinuxV6;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.filter = '';
    this.listeners = null;
    this.busy = false;
    this.explainSummary = '';
  }

  mount() {
    this.root = document.getElementById('linux-v6-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => {
      if (e.target.matches('[data-lv6-filter]')) {
        this.filter = e.target.value.trim().toLowerCase();
        this.updateFeatureListOnly();
      }
    }, { signal: this.listeners.signal });
    this.root.addEventListener('submit', (e) => {
      if (e.target.matches('[data-lv6-explain-form]')) {
        e.preventDefault();
        this.runExplain().catch(err => logWarn('Linux V6 explain failed:', err));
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
    if (e.target.closest('[data-lv6-refresh]')) {
      await this.refresh().catch(err => logWarn('Linux V6 refresh failed:', err));
      return;
    }
    if (e.target.closest('[data-lv6-explain]')) {
      await this.runExplain().catch(err => logWarn('Linux V6 explain failed:', err));
    }
  }

  async runExplain() {
    if (this.busy) return;
    const input = this.root?.querySelector('[data-lv6-query]');
    const query = input?.value?.trim();
    if (!query) {
      this.notify?.(t('linuxV6QueryRequired'), 'warning');
      return;
    }
    const btn = this.root?.querySelector('[data-lv6-explain]');
    this.busy = true;
    btn?.setAttribute('aria-busy', 'true');
    btn?.setAttribute('disabled', 'true');
    try {
      const res = await this.explainLinuxV6(query);
      if (res.success) {
        this.explainSummary = res.summary ?? t('linuxV6ExplainDone');
        this.notify?.(this.explainSummary.slice(0, 240), 'info');
      } else {
        this.explainSummary = res.error ?? t('linuxV6ExplainFailed');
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
    const el = this.root?.querySelector('[data-lv6-explain-status]');
    if (!el) return;
    el.textContent = this.explainSummary || '';
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('linuxV6Loading'), { skeleton: true });
    try {
      this.data = await this.getLinuxV6Snapshot(null);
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
    const host = this.root?.querySelector('[data-lv6-feature-list]');
    if (!host || !this.data) return;
    host.innerHTML = this.buildSubsystemHtml(this.groupFeatures())
      || `<p>${escapeHtml(t('linuxV6NoMatches'))}</p>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const groups = this.groupFeatures();
    const cat = this.data.catalog ?? {};
    const impl = cat.implemented ?? Object.keys(this.data.features ?? {}).length;
    const total = cat.total ?? 200;
    const health = this.data.crossSubsystem?.health;
    const score = health?.score ?? '—';

    const synth = ['peripherals', 'desktop']
      .map(key => {
        const block = this.data.crossSubsystem?.[key];
        if (!block?.narrative) return '';
        return `<div class="service-item ${statusClass(block.status)}"><strong>${escapeHtml(SYNTH_LABELS[key] ?? key)}</strong>
          <p>${escapeHtml(block.narrative)}</p></div>`;
      }).join('');

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-lv6-refresh>${escapeHtml(t('linuxV6Refresh'))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV6Filter'))}</span>
          <input type="search" data-lv6-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t('linuxV6FilterHint'))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t('linuxV6Catalog', { implemented: String(impl), total: String(total) }))}</p>
      <p class="monitor-hint">${escapeHtml(t('linuxV6HealthScore', { score: String(score) }))}</p>
      ${synth ? section(t('linuxV6Synthesis'), synth) : ''}
      <form class="monitor-controls" data-lv6-explain-form>
        <label class="monitor-control">
          <span>${escapeHtml(t('linuxV6Ask'))}</span>
          <input type="text" data-lv6-query placeholder="${escapeHtml(t('linuxV6AskHint'))}">
        </label>
        <button type="submit" class="action-btn" data-lv6-explain>${escapeHtml(t('linuxV6Explain'))}</button>
      </form>
      <div role="status" data-lv6-explain-status class="monitor-hint">${escapeHtml(this.explainSummary || '')}</div>
      <div data-lv6-feature-list>
        ${this.buildSubsystemHtml(groups) || `<p>${escapeHtml(t('linuxV6NoMatches'))}</p>`}
      </div>
    `;
  }
}

export default LinuxV6View;
