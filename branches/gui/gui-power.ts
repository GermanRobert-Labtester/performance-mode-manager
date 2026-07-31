// The GUI's Per-Process Power view: fetches CPU/GPU power estimates from
// the Monitoring layer and renders them as a ranked list, following the
// same mount/refresh/render shape and card markup as gui-diagnostics.js.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { finiteNumber } from './renderer-contracts.js';

type PowerSort = 'combined' | 'cpu' | 'gpu';

interface ProcessPowerEntry {
  readonly pid: number;
  readonly name: string;
  readonly cpuPercent: number;
  readonly estCpuPowerW: number;
  readonly gpuPercent: number;
  readonly estGpuPowerW: number | null;
}

interface PowertopEstimates {
  readonly available: boolean;
  readonly byName: Readonly<Record<string, number>>;
}

interface PowerViewOptions {
  readonly getProcessPower: () => Promise<unknown>;
  readonly getPowertopEstimates: () => Promise<unknown>;
}


function parseEntries(value: unknown): ProcessPowerEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return [];
    const row = candidate as Record<string, unknown>;
    const pid = finiteNumber(row.pid, -1);
    if (!Number.isInteger(pid) || pid <= 0) return [];
    return [{
      pid,
      name: typeof row.name === 'string' && row.name ? row.name : '?',
      cpuPercent: Math.max(0, finiteNumber(row.cpuPercent)),
      estCpuPowerW: Math.max(0, finiteNumber(row.estCpuPowerW)),
      gpuPercent: Math.max(0, finiteNumber(row.gpuPercent)),
      estGpuPowerW: typeof row.estGpuPowerW === 'number' && Number.isFinite(row.estGpuPowerW)
        ? Math.max(0, row.estGpuPowerW)
        : null,
    }];
  });
}

function parsePowertop(value: unknown): PowertopEstimates {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { available: false, byName: {} };
  }
  const row = value as Record<string, unknown>;
  const byName: Record<string, number> = {};
  if (typeof row.byName === 'object' && row.byName !== null && !Array.isArray(row.byName)) {
    for (const [name, watts] of Object.entries(row.byName)) {
      if (typeof watts === 'number' && Number.isFinite(watts) && watts >= 0) byName[name] = watts;
    }
  }
  return { available: row.available === true, byName };
}

const SORT_OPTIONS: Readonly<Record<PowerSort, (a: ProcessPowerEntry, b: ProcessPowerEntry) => number>> = {
  combined: (a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)),
  cpu: (a, b) => b.estCpuPowerW - a.estCpuPowerW,
  gpu: (a, b) => (b.estGpuPowerW ?? -1) - (a.estGpuPowerW ?? -1)
};
const MAX_VISIBLE_ENTRIES = 20;

export class PowerView {
  readonly getProcessPower: () => Promise<unknown>;
  readonly getPowertopEstimates: () => Promise<unknown>;
  root: HTMLElement | null;
  entries: ProcessPowerEntry[];
  powertop: PowertopEstimates;
  sortBy: PowerSort;
  listeners: AbortController | null;

  constructor({ getProcessPower, getPowertopEstimates }: PowerViewOptions) {
    this.getProcessPower = getProcessPower;
    this.getPowertopEstimates = getPowertopEstimates;
    this.root = null;
    this.entries = [];
    this.powertop = { available: false, byName: {} };
    this.sortBy = 'combined';
    this.listeners = null;
  }

  mount(): void {
    this.root = document.getElementById('power-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const sortBtn = target.closest<HTMLElement>('[data-power-sort]');
      if (sortBtn) {
        const sortBy = sortBtn.dataset.powerSort;
        if (sortBy !== 'combined' && sortBy !== 'cpu' && sortBy !== 'gpu') return;
        this.sortBy = sortBy;
        this.render();
        return;
      }
      if (target.closest('[data-power-refresh]')) {
        this.refresh().catch(err => logWarn('Power refresh failed:', err));
      }
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.entries = [];
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('powerSampling'), { skeleton: true });
    try {
      const [entries, powertopEstimates] = await Promise.all([
        this.getProcessPower(),
        this.getPowertopEstimates()
      ]);
      this.entries = parseEntries(entries);
      this.powertop = parsePowertop(powertopEstimates);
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

  render(): void {
    if (!this.root) return;
    const sorted = [...this.entries].sort(SORT_OPTIONS[this.sortBy] ?? SORT_OPTIONS.combined);
    const visible = sorted.slice(0, MAX_VISIBLE_ENTRIES);

    const sortButton = (key: PowerSort, labelKey: string): string =>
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
