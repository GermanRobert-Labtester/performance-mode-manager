// The GUI's Per-Process Power view: fetches CPU/GPU power estimates from
// the Monitoring layer and renders them as a ranked list, following the
// same mount/refresh/render shape and card markup as gui-diagnostics.js.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const SORT_OPTIONS = {
  combined: (a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)),
  cpu: (a, b) => b.estCpuPowerW - a.estCpuPowerW,
  gpu: (a, b) => (b.estGpuPowerW ?? -1) - (a.estGpuPowerW ?? -1)
};
const MAX_VISIBLE_ENTRIES = 20;

export class PowerView {
  constructor({ getProcessPower, getPowertopEstimates }) {
    this.getProcessPower = getProcessPower;
    this.getPowertopEstimates = getPowertopEstimates;
    this.root = null;
    this.entries = [];
    this.powertop = { available: false, byName: {} };
    this.sortBy = 'combined';
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('power-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const sortBtn = e.target.closest('[data-power-sort]');
      if (sortBtn) {
        this.sortBy = sortBtn.dataset.powerSort;
        this.render();
        return;
      }
      if (e.target.closest('[data-power-refresh]')) {
        this.refresh().catch(err => logWarn('Power refresh failed:', err));
      }
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.entries = [];
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('powerSampling'), { skeleton: true });
    try {
      const [entries, powertopEstimates] = await Promise.all([
        this.getProcessPower(),
        this.getPowertopEstimates()
      ]);
      this.entries = Array.isArray(entries) ? entries : [];
      this.powertop = powertopEstimates && typeof powertopEstimates === 'object'
        ? powertopEstimates
        : { available: false, byName: {} };
    } catch (e) {
      logWarn('Power fetch failed:', e);
      this.root.innerHTML = `
        ${loadingState(t('powerFailed'), { error: true })}
        <button type="button" class="action-btn" data-power-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    const sorted = [...this.entries].sort(SORT_OPTIONS[this.sortBy] ?? SORT_OPTIONS.combined);
    const visible = sorted.slice(0, MAX_VISIBLE_ENTRIES);

    const sortButton = (key, labelKey) =>
      `<button type="button" class="seg-btn" data-power-sort="${key}" aria-pressed="${this.sortBy === key}">${escapeHtml(t(labelKey))}</button>`;

    const controls = `
      <div class="monitor-controls">
        <div class="monitor-control">
          <span>${escapeHtml(t('powerSortBy'))}</span>
          <div class="seg">
            ${sortButton('combined', 'powerSortCombined')}
            ${sortButton('cpu', 'powerSortCpu')}
            ${sortButton('gpu', 'powerSortGpu')}
          </div>
        </div>
        <button type="button" class="action-btn" data-power-refresh>${escapeHtml(t('powerRefresh'))}</button>
      </div>`;

    if (visible.length === 0) {
      this.root.innerHTML = controls + emptyState(t('powerNoConsumers'), { icon: '🔋' });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }

    const rows = visible.map(entry => {
      const gpuPowerLabel = entry.estGpuPowerW == null
        ? t('powerNotAvailable')
        : `${entry.estGpuPowerW.toFixed(1)} W`;
      const powertopWatts = this.powertop.available
        ? this.powertop.byName?.[entry.name?.toLowerCase()]
        : undefined;
      const powertopBadge = powertopWatts != null
        ? `<span class="pill" title="${escapeHtml(t('powerPowertopHint'))}">powertop: ${powertopWatts.toFixed(2)} W</span>`
        : '';
      return `
        <div class="service-item" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">${escapeHtml(entry.name)} <span class="item-description">PID ${entry.pid}</span></span>
              <span class="item-description">
                ${escapeHtml(t('powerCpuLabel'))} ${entry.cpuPercent.toFixed(1)}% — ${entry.estCpuPowerW.toFixed(1)} W
                &nbsp;·&nbsp;
                ${escapeHtml(t('powerGpuLabel'))} ${entry.gpuPercent.toFixed(1)}% — ${gpuPowerLabel}
                ${powertopBadge}
              </span>
            </div>
          </div>
        </div>`;
    }).join('');

    this.root.innerHTML = controls + `<div class="services-list" role="list">${rows}</div>`;
    this.root.setAttribute('aria-busy', 'false');
  }
}
