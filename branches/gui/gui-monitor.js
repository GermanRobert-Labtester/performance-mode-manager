// The GUI's System Monitor: the same fields, styles, layouts and process views
// as the TUI, but expressed the way a browser wants them.
//
// The split of responsibility: JavaScript decides *which* cards exist and, for
// the single-panel layouts, which one is showing. Everything about how they look
// and arrange — columns, borders, bar glyphs, weights, the accent — is CSS,
// driven by the data-* attributes set on the monitor root. That is why adding a
// style here is a palette entry plus a CSS rule, not a new render path.

import { warn as logWarn } from './log.js';
import {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND, SINGLE_PANEL_LAYOUTS
} from '../shared/monitor-config.js';
import {
  MONITOR_STYLES, STYLE_IDS, getStyle, isAccentOverridden
} from '../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW } from '../shared/process-views.js';
import { formatBytes, formatBytesPerSec, formatUptime, formatPercent, isDefined, truncate } from '../shared/format.js';
import { escapeHtml, bar, loadingState, emptyState } from './gui-dom.js';
import {
  renderProcessPanel, renderProcessModes, renderProcessListOnly, syncProcessModeButtons
} from './gui-processes.js';
import { t } from './i18n.js';
import { storageParse, storageSetJson } from './storage.js';
import { throttle } from '../shared/perf/index.js';
import { correlateAtPoint } from '../shared/monitoring/correlate.js';
import { chartAccessibleSummary } from './a11y.js';

const STORAGE_KEY = 'monitorSettings';
const LEGACY_FIELDS_KEY = 'monitorFields'; // what the 4-field version wrote

function loadSettings() {
  const defaults = {
    fields: Object.fromEntries(MONITOR_FIELD_IDS.map(id => [id, false])),
    style: STYLE_IDS[0],
    layout: DEFAULT_LAYOUT,
    legend: DEFAULT_LEGEND,
    bold: true,
    underline: false,
    processView: DEFAULT_PROCESS_VIEW,
    focusIndex: 0
  };

  const saved = storageParse(STORAGE_KEY, null);
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    return {
      ...defaults,
      ...saved,
      fields: { ...defaults.fields, ...(saved.fields && typeof saved.fields === 'object' ? saved.fields : {}) },
      // Anything unrecognised (a renamed style, a hand-edited value) falls
      // back rather than leaving the monitor in a state it can't render.
      style: STYLE_IDS.includes(saved.style) ? saved.style : defaults.style,
      layout: MONITOR_LAYOUT_IDS.includes(saved.layout) ? saved.layout : defaults.layout,
      legend: LEGEND_POSITIONS.includes(saved.legend) ? saved.legend : defaults.legend,
      processView: PROCESS_VIEW_IDS.includes(saved.processView)
        ? saved.processView
        : defaults.processView,
      focusIndex: Number.isFinite(saved.focusIndex) ? Math.max(0, saved.focusIndex) : defaults.focusIndex
    };
  }

  // Carry across the field choices made in the 4-field version rather than
  // silently resetting them.
  const legacy = storageParse(LEGACY_FIELDS_KEY, null);
  if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
    return { ...defaults, fields: { ...defaults.fields, ...legacy } };
  }
  return defaults;
}

// --- Field cards -------------------------------------------------------------
// Each returns { id, title, html, summary }. The summary is the condensed form
// Split View and Ticker use, so those layouts never re-derive anything.

const row = (label, value) =>
  `<div class="monitor-stat-row"><dt class="monitor-stat-label">${label}</dt><dd class="monitor-stat-value">${value}</dd></div>`;

function shouldAnimateMonitor() {
  const effects = document.body?.getAttribute('data-effects') ?? 'auto';
  if (effects === 'reduced') return false;
  if (effects === 'auto' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return false;
  return true;
}

const empty = message => emptyState(message, { icon: '◇' });

function normalizePercents(values) {
  if (!Array.isArray(values)) return [];
  return values
    .map(value => (Number.isFinite(value) ? value : Number(value)))
    .filter(value => Number.isFinite(value));
}

const CARDS = {
  perCoreCpu(stats) {
    const cores = normalizePercents(stats?.perCoreCpu);
    const html = cores.length === 0
      ? empty(t('noPerCoreData'))
      : `<div class="monitor-core-grid">${cores.map((pct, i) => `
          <div class="monitor-core">
            <span>${escapeHtml(t('coreLabel', { index: i }))}</span>
            ${bar(pct, { label: t('coreLabel', { index: i }) })}
            <span>${formatPercent(pct, 0)}</span>
          </div>`).join('')}</div>`;
    const peak = cores.length ? Math.max(...cores) : 0;
    return {
      title: t('perCoreCpu'),
      html,
      summary: t('coresPeak', { count: cores.length, peak: peak.toFixed(0) })
    };
  },

  disk(stats) {
    const d = stats.disk;
    if (!d) return { title: t('rootDisk'), html: empty(t('diskUnavailable')), summary: t('diskNa') };
    return {
      title: t('rootDisk'),
      html: bar(d.usedPercent, { label: t('rootDisk'), precision: 1 })
        + `<dl class="monitor-stat-list">${row(t('used'), formatPercent(d.usedPercent, 1))
        + row(t('usedTotal'), `${formatBytes(d.used)} / ${formatBytes(d.total)}`)}</dl>`,
      summary: `disk ${formatPercent(d.usedPercent, 0)}`
    };
  },

  network(stats) {
    const net = stats.network ?? { rxBytesPerSec: 0, txBytesPerSec: 0 };
    return {
      title: t('networkThroughput'),
      html: `<dl class="monitor-stat-list">${
        row(`↓ ${t('download')}`, formatBytesPerSec(net.rxBytesPerSec))
        + row(`↑ ${t('upload')}`, formatBytesPerSec(net.txBytesPerSec))
      }</dl>`,
      summary: `↓${formatBytesPerSec(net.rxBytesPerSec)} ↑${formatBytesPerSec(net.txBytesPerSec)}`
    };
  },

  uptime(stats) {
    const load = stats.loadAvg ?? { one: 0, five: 0, fifteen: 0 };
    return {
      title: t('uptimeLoad'),
      html: `<dl class="monitor-stat-list">${
        row(t('uptime'), formatUptime(stats.uptime))
        + row(t('loadAverage'),
          `${Number(load.one).toFixed(2)} / ${Number(load.five).toFixed(2)} / ${Number(load.fifteen).toFixed(2)}`)
      }</dl>`,
      summary: `up ${formatUptime(stats.uptime)}, load ${Number(load.one).toFixed(2)}`
    };
  },

  cpuDetails(stats) {
    const cd = stats.cpuDetails ?? {};
    const parts = [];
    if (cd.modelName) parts.push(row(t('model'), escapeHtml(cd.modelName)));
    if (isDefined(cd.coreCount)) parts.push(row(t('cores'), escapeHtml(t('logicalCores', { count: cd.coreCount }))));
    if (cd.governor) parts.push(row(t('governor'), `<span class="pill">${escapeHtml(cd.governor)}</span>`));
    if (isDefined(cd.curFreqMhz)) {
      const ghz = mhz => (mhz / 1000).toFixed(2);
      parts.push(row(t('frequency'), `${ghz(cd.curFreqMhz)} GHz`
        + ` <small>(min ${cd.minFreqMhz ? ghz(cd.minFreqMhz) : '?'}`
        + ` / max ${cd.maxFreqMhz ? ghz(cd.maxFreqMhz) : '?'})</small>`));
    }
    if (isDefined(cd.turbo)) {
      parts.push(row(t('turboLabel'), cd.turbo
        ? `<span class="pill pill-on">${escapeHtml(t('enabled'))}</span>`
        : `<span class="pill pill-off">${escapeHtml(t('disabled'))}</span>`));
    }
    return {
      title: t('cpuDetails'),
      html: parts.length ? `<dl class="monitor-stat-list">${parts.join('')}</dl>` : empty(t('cpuDetailsUnavailable')),
      summary: isDefined(cd.curFreqMhz)
        ? `${(cd.curFreqMhz / 1000).toFixed(1)}GHz ${cd.governor ?? ''}`.trim()
        : 'cpu n/a'
    };
  },

  memDetails(stats) {
    const md = stats.memDetails;
    if (!md) return { title: t('memoryBreakdown'), html: empty(t('memoryUnavailable')), summary: t('memNa') };

    const usedPct = md.total > 0 ? (md.used / md.total) * 100 : 0;
    let html = bar(usedPct, { label: t('memoryBreakdown') })
      + `<dl class="monitor-stat-list">${
        row(t('usedTotal'), `${formatBytes(md.used)} / ${formatBytes(md.total)}`)
        + row(t('available'), formatBytes(md.available))
        + row(t('cachedBuffers'), `${formatBytes(md.cached)} / ${formatBytes(md.buffers)}`)
      }`;

    if (md.swapTotal > 0) {
      html += `</dl>${bar((md.swapUsed / md.swapTotal) * 100, { label: t('swap') })}<dl class="monitor-stat-list">`
        + row(t('swapUsedTotal'), `${formatBytes(md.swapUsed)} / ${formatBytes(md.swapTotal)}`);
    } else {
      html += row(t('swap'), t('none'));
    }
    html += '</dl>';
    return { title: t('memoryBreakdown'), html, summary: `ram ${formatPercent(usedPct, 0)}` };
  },

  allDisks(stats) {
    const disks = (Array.isArray(stats?.allDisks) ? stats.allDisks : [])
      .filter(d => d && typeof d === 'object' && typeof d.target === 'string');
    if (disks.length === 0) {
      return { title: t('allFilesystems'), html: empty(t('noFilesystems')), summary: 'no disks' };
    }
    const html = disks.map(d => `
      <div class="monitor-disk">
        <span class="monitor-disk-name" title="${escapeHtml(d.target)}">${escapeHtml(truncate(d.target, 22))}</span>
        ${bar(d.usedPercent, { label: d.target })}
        <span class="monitor-disk-size">${formatBytes(d.usedBytes)} / ${formatBytes(d.sizeBytes)}</span>
      </div>`).join('');
    return {
      title: t('allFilesystems'),
      html,
      summary: t('filesystemsCount', { count: disks.length })
    };
  },

  battery(stats) {
    const bat = stats.battery;
    if (!bat) {
      return { title: t('battery'), html: empty(t('noBattery')), summary: 'no battery' };
    }
    let html = `<dl class="monitor-stat-list">${row(t('status'), `<span class="pill">${escapeHtml(bat.status)}</span>`)}`;
    if (isDefined(bat.capacity)) {
      html = bar(bat.capacity, { label: t('battery') }) + html + row(t('charge'), formatPercent(bat.capacity, 0));
    }
    if (isDefined(bat.timeRemainingMin)) {
      const hours = Math.floor(bat.timeRemainingMin / 60);
      const mins = bat.timeRemainingMin % 60;
      html += row(bat.status === 'Charging' ? t('timeToFull') : t('timeLeft'), `${hours}h ${mins}m`);
    }
    if (isDefined(bat.powerNowW)) html += row(t('powerDraw'), `${Number(bat.powerNowW).toFixed(2)} W`);
    html += '</dl>';
    return {
      title: t('battery'),
      html,
      summary: isDefined(bat.capacity) ? `batt ${bat.capacity}% ${bat.status}` : `batt ${bat.status}`
    };
  },

  topProcesses(stats, { processView }) {
    const procs = stats.topProcesses ?? [];
    return {
      title: t('topProcesses'),
      html: `<div class="monitor-process-modes">${renderProcessModes(processView)}</div>`
        + `<div class="monitor-process-list">${renderProcessPanel(procs, processView)}</div>`,
      summary: procs.length ? t('trackedProcs', { count: procs.length }) : t('noProcs')
    };
  },

  sysInfo(stats) {
    const si = stats.sysInfo ?? {};
    const parts = [];
    if (si.distro) parts.push(row(t('os'), escapeHtml(si.distro)));
    if (si.kernel) parts.push(row(t('kernel'), escapeHtml(si.kernel)));
    if (si.arch) parts.push(row(t('architecture'), escapeHtml(si.arch)));
    if (si.hostname) parts.push(row(t('host'), escapeHtml(si.hostname)));
    return {
      title: t('systemInformation'),
      html: parts.length
        ? `<dl class="monitor-stat-list">${parts.join('')}</dl>`
        : empty(t('sysInfoUnavailable')),
      summary: si.hostname ?? 'system'
    };
  }
};

export class MonitorView {
  constructor({ getStats, onKill, onProcessViewChange, getKernelEvents }) {
    this.getStats = getStats;
    this.getKernelEvents = getKernelEvents;
    this.onKill = onKill;
    this.onProcessViewChange = onProcessViewChange;
    this.settings = loadSettings();
    this.stats = null;
    this.pointerActive = false;
    this.pendingRender = false;
    this.renderFingerprint = '';
    this.refreshPromise = null;
    this.refreshQueued = false;
    this.bindAbort = null;
    this.themeObserver = null;
    // Coalesce rapid poll-driven re-renders (pointer-up + refresh race).
    this.throttledRender = throttle(() => this.render(), 80);
    this.metricHistory = [];
    this.kernelEvents = [];
    this.correlationTip = null;
  }

  layoutFingerprint() {
    const fields = MONITOR_FIELD_IDS.filter(id => this.settings.fields[id]).join(',');
    return [
      this.settings.layout,
      this.settings.style,
      this.settings.processView,
      this.settings.focusIndex,
      fields
    ].join('|');
  }

  setProcessView(viewId) {
    if (!PROCESS_VIEW_IDS.includes(viewId) || this.settings.processView === viewId) return;
    this.settings.processView = viewId;
    this.save();
    this.render();
  }

  save() {
    storageSetJson(STORAGE_KEY, this.settings);
  }

  get root() {
    return document.getElementById('monitor');
  }

  anyFieldEnabled() {
    return MONITOR_FIELD_IDS.some(id => this.settings.fields[id]);
  }

  // --- Mounting ---------------------------------------------------------------

  mount() {
    this.renderControls();
    this.bind();
    this.applyAttributes();

    // Whether a fixed accent stands down depends on the global theme, which the
    // appearance manager owns and changes without telling anyone. Watching the
    // attribute keeps the "using theme accent" note honest no matter who
    // switched the theme, without the two modules having to know about each other.
    this.themeObserver = new MutationObserver(() => this.applyAttributes());
    this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
  }

  destroy() {
    this.bindAbort?.abort();
    this.bindAbort = null;
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.throttledRender?.cancel?.();
    this.refreshPromise = null;
    this.refreshQueued = false;
  }

  localize() {
    this.renderControls();
    this.bind();
    this.applyAttributes();
    this.renderFingerprint = '';
    this.render();
  }

  renderControls() {
    const styleOptions = MONITOR_STYLES.map(style =>
      `<option value="${style.id}">${escapeHtml(style.name)}</option>`).join('');
    const layoutOptions = MONITOR_LAYOUTS.map(layout =>
      `<option value="${layout.id}" title="${escapeHtml(layout.description)}">${escapeHtml(layout.name)}</option>`).join('');
    const fieldToggles = MONITOR_FIELDS.map(field => `
      <label class="custom-checkbox">
        <input type="checkbox" data-monitor-field="${field.id}"> ${escapeHtml(field.label)}
      </label>`).join('');

    const controls = document.getElementById('monitor-controls');
    if (controls) {
      controls.innerHTML = `
        <div class="monitor-control">
          <label for="monitor-style">${t('style')}</label>
          <select id="monitor-style" class="monitor-select">${styleOptions}</select>
          <small class="monitor-accent-note" id="monitor-accent-note"></small>
        </div>
        <div class="monitor-control">
          <label for="monitor-layout">${t('layout')}</label>
          <select id="monitor-layout" class="monitor-select">${layoutOptions}</select>
        </div>
        <div class="monitor-control">
          <span>${t('keyLegend')}</span>
          <div class="seg">
            <button type="button" class="seg-btn" data-legend-option="top" aria-pressed="false">${t('top')}</button>
            <button type="button" class="seg-btn" data-legend-option="side" aria-pressed="false">${t('side')}</button>
          </div>
        </div>
        <div class="monitor-control">
          <span>${t('text')}</span>
          <div class="seg">
            <button type="button" class="seg-btn" data-monitor-toggle="bold" title="Bold headings" aria-pressed="false">${t('bold')}</button>
            <button type="button" class="seg-btn" data-monitor-toggle="underline" title="Underline headings" aria-pressed="false">${t('underline')}</button>
          </div>
        </div>
      `;
    }

    const legend = document.getElementById('monitor-settings');
    if (legend) legend.innerHTML = fieldToggles;
  }

  bind() {
    const root = this.root;
    if (!root) return;

    this.bindAbort?.abort();
    this.bindAbort = new AbortController();
    const { signal } = this.bindAbort;

    root.querySelectorAll('[data-monitor-field]').forEach(box => {
      try {
        const id = box.dataset.monitorField;
        if (!id) return;
        box.checked = !!this.settings.fields[id];
        box.addEventListener('change', () => {
          try {
            this.settings.fields[id] = box.checked;
            this.save();
            this.refresh()?.catch?.(error => logWarn('Monitor refresh after field toggle failed:', error));
          } catch (error) {
            logWarn('Monitor field toggle failed:', error);
          }
        }, { signal });
      } catch (error) {
        logWarn('Monitor field bind failed:', error);
      }
    });

    const style = document.getElementById('monitor-style');
    if (style) {
      style.value = this.settings.style;
      style.addEventListener('change', () => {
        this.settings.style = style.value;
        this.save();
        this.applyAttributes();
        this.render();
      }, { signal });
    }

    const layout = document.getElementById('monitor-layout');
    if (layout) {
      layout.value = this.settings.layout;
      layout.addEventListener('change', () => {
        this.settings.layout = layout.value;
        this.settings.focusIndex = 0;
        this.save();
        this.applyAttributes();
        this.render();
      }, { signal });
    }

    root.querySelectorAll('[data-legend-option]').forEach(btn => {
      btn.addEventListener('click', () => {
        try {
          this.settings.legend = btn.dataset.legendOption;
          this.save();
          this.applyAttributes();
        } catch (error) {
          logWarn('Legend option update failed:', error);
        }
      }, { signal });
    });

    root.querySelectorAll('[data-monitor-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        try {
          const key = btn.dataset.monitorToggle;
          if (!key) return;
          this.settings[key] = !this.settings[key];
          this.save();
          this.applyAttributes();
        } catch (error) {
          logWarn('Monitor text toggle failed:', error);
        }
      }, { signal });
    });

    // Delegated on the whole monitor tab. Polling re-renders the panel on a timer;
    // deferring render while the pointer is down keeps clicks from being cancelled
    // when the DOM is replaced between mousedown and mouseup.
    if (this.interactionBound) return;
    this.interactionBound = true;
    const monitorRoot = this.root;
    const content = document.getElementById('monitor-content');

    const releasePointer = () => {
      const finish = () => {
        this.pointerActive = false;
        if (this.pendingRender) {
          this.pendingRender = false;
          this.throttledRender();
        }
      };
      if (shouldAnimateMonitor()) {
        requestAnimationFrame(() => {
          requestAnimationFrame(finish);
        });
      } else {
        finish();
      }
    };

    monitorRoot?.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
        this.pointerActive = true;
      }
    });
    monitorRoot?.addEventListener('pointerup', releasePointer);
    monitorRoot?.addEventListener('pointercancel', releasePointer);

    content?.addEventListener('mouseenter', (event) => {
      const card = event.target.closest('[data-field]');
      if (!card) return;
      const field = card.dataset.field;
      const point = this.metricHistory.findLast?.(p => p.field === field) ?? this.metricHistory.at(-1);
      if (!point) return;
      const correlation = correlateAtPoint({
        timestamp: point.timestamp,
        metricKey: point.metricKey,
        metricValue: point.value,
        events: this.kernelEvents,
        series: this.metricHistory.filter(p => p.metricKey === point.metricKey).map(p => ({
          timestamp: p.timestamp,
          value: p.value,
        })),
      });
      this.correlationTip = correlation.narrative;
      const tip = content.querySelector('[data-correlation-tip]');
      if (tip) tip.textContent = correlation.narrative ?? '';
    }, { signal, capture: true });

    const applyProcessView = (viewId) => {
      if (!viewId || viewId === this.settings.processView) return;
      this.settings.processView = viewId;
      this.save();
      this.onProcessViewChange?.(viewId);
      this.renderFingerprint = '';
      this.render();
    };

    const handleMonitorClick = (event) => {
      const viewBtn = event.target.closest('[data-process-view]');
      if (viewBtn) {
        applyProcessView(viewBtn.dataset.processView);
        return;
      }
      const navBtn = event.target.closest('[data-panel-index]');
      if (navBtn) {
        this.settings.focusIndex = Number(navBtn.dataset.panelIndex);
        this.save();
        this.renderFingerprint = '';
        this.render();
        return;
      }
      const killBtn = event.target.closest('[data-action="kill"]');
      if (killBtn) this.onKill?.(killBtn.dataset.pid);
    };

    content?.addEventListener('click', handleMonitorClick);

    // Keyboard navigation for single-panel layouts and process view modes.
    content?.addEventListener('keydown', (event) => {
      try {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          const cards = this.buildCards();
          if (cards.length <= 1) return;
          if (!SINGLE_PANEL_LAYOUTS.has(this.settings.layout)) return;
          event.preventDefault();
          const delta = event.key === 'ArrowRight' ? 1 : -1;
          const next = (this.settings.focusIndex + delta + cards.length) % cards.length;
          this.settings.focusIndex = next;
          this.save();
          this.renderFingerprint = '';
          this.render();
          content.querySelector('[data-panel-index].active, [data-panel-index][aria-pressed="true"]')?.focus();
          return;
        }
        if (event.key === 'Home' || event.key === 'End') {
          const cards = this.buildCards();
          if (cards.length === 0 || !SINGLE_PANEL_LAYOUTS.has(this.settings.layout)) return;
          event.preventDefault();
          this.settings.focusIndex = event.key === 'Home' ? 0 : cards.length - 1;
          this.save();
          this.renderFingerprint = '';
          this.render();
          return;
        }
        // Digit keys 1–9 jump to panel N in single-panel layouts.
        if (/^[1-9]$/.test(event.key) && SINGLE_PANEL_LAYOUTS.has(this.settings.layout)) {
          const cards = this.buildCards();
          const index = Number(event.key) - 1;
          if (index < cards.length) {
            event.preventDefault();
            this.settings.focusIndex = index;
            this.save();
            this.renderFingerprint = '';
            this.render();
          }
          return;
        }
        // j/k vim-style panel navigation
        if ((event.key === 'j' || event.key === 'k') && SINGLE_PANEL_LAYOUTS.has(this.settings.layout)) {
          const cards = this.buildCards();
          if (cards.length <= 1) return;
          event.preventDefault();
          const delta = event.key === 'j' ? 1 : -1;
          this.settings.focusIndex = (this.settings.focusIndex + delta + cards.length) % cards.length;
          this.save();
          this.renderFingerprint = '';
          this.render();
          return;
        }
        if (event.key === 'r' || event.key === 'R') {
          if (event.target.closest('input, textarea, select')) return;
          event.preventDefault();
          this.refresh()?.catch?.(error => logWarn('Monitor refresh shortcut failed:', error));
        }
      } catch (error) {
        logWarn('Monitor keyboard navigation failed:', error);
      }
    });

    // Document-level shortcut help region for AT users.
    if (!document.getElementById('monitor-shortcut-hint') && this.root) {
      const hint = document.createElement('p');
      hint.id = 'monitor-shortcut-hint';
      hint.className = 'sr-only';
      hint.textContent = t('monitorShortcuts');
      this.root.prepend(hint);
    }
  }

  // The attributes are the whole styling contract: CSS keys every style, layout,
  // legend position and text toggle off these, so JS never touches a color.
  applyAttributes() {
    const root = this.root;
    if (!root) return;

    root.setAttribute('data-monitor-style', this.settings.style);
    root.setAttribute('data-monitor-layout', this.settings.layout);
    root.setAttribute('data-legend', this.settings.legend);
    root.setAttribute('data-monitor-bold', String(this.settings.bold));
    root.setAttribute('data-monitor-underline', String(this.settings.underline));

    root.querySelectorAll('[data-legend-option]').forEach(btn => {
      const active = btn.dataset.legendOption === this.settings.legend;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    root.querySelectorAll('[data-monitor-toggle]').forEach(btn => {
      const active = !!this.settings[btn.dataset.monitorToggle];
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    // Tell the user when a style's signature color has stood down, otherwise
    // picking "Matrix Rain" on the Paper theme just looks broken.
    const note = document.getElementById('monitor-accent-note');
    if (note) {
      const themeKey = document.body.getAttribute('data-theme');
      const overridden = isAccentOverridden(getStyle(this.settings.style), themeKey);
      note.textContent = overridden ? t('usingThemeAccent') : '';
    }
  }

  // --- Rendering --------------------------------------------------------------

  recordMetricSample(stats) {
    if (!stats) return;
    const now = Date.now();
    const samples = [
      { field: 'perCoreCpu', metricKey: 'cpu', value: stats.cpu },
      { field: 'memDetails', metricKey: 'ram', value: stats.ram },
    ].filter(s => Number.isFinite(s.value));
    for (const sample of samples) {
      this.metricHistory.push({ ...sample, timestamp: now });
    }
    if (this.metricHistory.length > 120) this.metricHistory.splice(0, this.metricHistory.length - 120);
  }

  async refresh() {
    if (this.refreshPromise) {
      this.refreshQueued = true;
      return this.refreshPromise;
    }
    this.refreshPromise = this.performRefresh();
    let refreshError = null;
    try {
      await this.refreshPromise;
    } catch (error) {
      logWarn('Monitor refresh failed:', error);
      refreshError = error;
    } finally {
      this.refreshPromise = null;
    }
    const shouldRefreshAgain = this.refreshQueued;
    this.refreshQueued = false;
    if (shouldRefreshAgain) await this.refresh();
    if (refreshError) throw refreshError;
  }

  async performRefresh() {
    const container = document.getElementById('monitor-content');
    if (!container) return;

    if (!this.anyFieldEnabled()) {
      this.stats = null;
      container.innerHTML = loadingState(t('enableParameters'));
      return;
    }

    if (!this.stats) {
      container.innerHTML = loadingState(t('loadingMonitor'), { skeleton: true });
    }

    try {
      const statsPromise = this.getStats();
      const eventsPromise = this.getKernelEvents?.(300_000)?.catch?.(() => null) ?? Promise.resolve(null);
      const [stats, kernelPayload] = await Promise.all([statsPromise, eventsPromise]);
      this.stats = stats;
      if (Array.isArray(kernelPayload?.events)) {
        this.kernelEvents = kernelPayload.events;
      }
      this.recordMetricSample(this.stats);
    } catch (e) {
      logWarn('Extended stats fetch failed:', e);
      container.innerHTML = loadingState(t('extendedStatsFailed'), { error: true });
      return;
    }
    if (this.pointerActive) {
      this.pendingRender = true;
      return;
    }
    this.render();
  }

  buildCards() {
    if (!this.stats) return [];
    const cards = [];
    for (const field of MONITOR_FIELDS) {
      if (!this.settings.fields[field.id]) continue;
      const builder = CARDS[field.id];
      if (typeof builder !== 'function') continue;
      try {
        cards.push({
          id: field.id,
          short: field.short,
          ...builder(this.stats, { processView: this.settings.processView })
        });
      } catch (error) {
        logWarn(`Monitor card "${field.id}" failed:`, error);
      }
    }
    return cards;
  }

  updateTopProcessesCard(article) {
    const modes = article.querySelector('.monitor-process-modes');
    const list = article.querySelector('.monitor-process-list');
    if (!modes || !list) return false;
    syncProcessModeButtons(modes, this.settings.processView);
    list.innerHTML = renderProcessListOnly(
      this.stats?.topProcesses ?? [],
      this.settings.processView
    );
    return true;
  }

  updateValuesInPlace(cards) {
    const container = document.getElementById('monitor-content');
    if (!container) return false;
    const layout = this.settings.layout;

    if (layout === 'ticker') {
      const strip = container.querySelector('.monitor-ticker');
      if (!strip) return false;
      strip.innerHTML = this.chips(cards);
      return true;
    }

    if (layout === 'split') {
      const strip = container.querySelector('.monitor-strip:not(.monitor-ticker)');
      if (!strip) return false;
      const metrics = cards.filter(card => card.id !== 'topProcesses');
      strip.innerHTML = metrics.length
        ? this.chips(metrics)
        : emptyState(t('noMetricPanels'));
      const procCard = cards.find(card => card.id === 'topProcesses');
      if (procCard) {
        const article = container.querySelector('[data-field="topProcesses"]');
        if (!article || !this.updateTopProcessesCard(article)) return false;
      }
      return true;
    }

    if (SINGLE_PANEL_LAYOUTS.has(layout)) {
      const index = this.settings.focusIndex;
      const current = cards[index];
      if (!current) return false;
      const article = container.querySelector(`[data-field="${current.id}"]`);
      if (!article) return false;
      if (current.id === 'topProcesses') {
        if (!this.updateTopProcessesCard(article)) return false;
      } else {
        const body = article.querySelector('.monitor-card-body');
        if (!body) return false;
        body.innerHTML = current.html;
      }
      container.querySelectorAll('[data-panel-index]').forEach(btn => {
        const active = Number(btn.dataset.panelIndex) === index;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      return true;
    }

    for (const card of cards) {
      const article = container.querySelector(`[data-field="${card.id}"]`);
      if (!article) return false;
      if (card.id === 'topProcesses') {
        if (!this.updateTopProcessesCard(article)) return false;
        continue;
      }
      const body = article.querySelector('.monitor-card-body');
      if (!body) return false;
      body.innerHTML = card.html;
    }
    return true;
  }

  render() {
    const container = document.getElementById('monitor-content');
    if (!container) return;
    if (!this.anyFieldEnabled()) {
      container.innerHTML = loadingState(t('enableParameters'));
      this.renderFingerprint = '';
      return;
    }

    const cards = this.buildCards();
    if (cards.length === 0) {
      container.innerHTML = loadingState(t('collectingData'), { skeleton: true });
      this.renderFingerprint = '';
      return;
    }

    const layout = this.settings.layout;
    this.settings.focusIndex = Math.min(this.settings.focusIndex, cards.length - 1);
    const fingerprint = this.layoutFingerprint();

    if (fingerprint === this.renderFingerprint && this.updateValuesInPlace(cards)) {
      return;
    }

    this.renderFingerprint = fingerprint;
    container.classList.toggle('dashboard-grid', layout === 'grid' || layout === 'dashboard');
    const body = SINGLE_PANEL_LAYOUTS.has(layout)
      ? this.renderSinglePanel(cards, layout)
      : layout === 'split' ? this.renderSplit(cards)
      : layout === 'ticker' ? this.renderTicker(cards)
      : cards.map(card => this.cardHtml(card)).join('');
    container.innerHTML = `${body}<p class="monitor-correlation-tip" data-correlation-tip aria-live="polite">${escapeHtml(this.correlationTip ?? '')}</p>`;
  }

  cardHtml(card) {
    const headingId = `monitor-card-${card.id}-title`;
    const descId = `monitor-card-${card.id}-desc`;
    const alt = chartAccessibleSummary({ label: card.title, value: card.summary, trend: 'stable' });
    return `
      <article class="monitor-card" data-field="${card.id}" aria-labelledby="${headingId}" aria-describedby="${descId}">
        <h4 id="${headingId}">${escapeHtml(card.title)}</h4>
        <span id="${descId}" class="sr-only">${escapeHtml(alt)}</span>
        <div class="monitor-card-body">${card.html}</div>
      </article>`;
  }

  // Sidebar and Focus both show one panel at a time; they differ only in whether
  // the panel list is a column or a pair of arrows.
  renderSinglePanel(cards, layout) {
    const index = this.settings.focusIndex;
    const current = cards[index];

    if (layout === 'focus') {
      const prev = (index - 1 + cards.length) % cards.length;
      const next = (index + 1) % cards.length;
      return `
        <nav class="monitor-focus-nav" aria-label="${t('monitorPanels')}">
          <button type="button" class="seg-btn" data-panel-index="${prev}" aria-label="${t('previousPanel')}">←</button>
          <span>${escapeHtml(t('panelOf', { title: current.title, index: index + 1, total: cards.length }))}</span>
          <button type="button" class="seg-btn" data-panel-index="${next}" aria-label="${t('nextPanel')}">→</button>
        </nav>
        ${this.cardHtml(current)}`;
    }

    const nav = cards.map((card, i) => `
      <button type="button"
              class="monitor-nav-item${i === index ? ' active' : ''}"
              data-panel-index="${i}"
              aria-pressed="${i === index}">${escapeHtml(card.title)}</button>`).join('');
    return `<nav class="monitor-nav" aria-label="${t('monitorPanels')}">${nav}</nav>${this.cardHtml(current)}`;
  }

  chips(cards) {
    return cards.map(card => `
      <span class="monitor-chip">
        <em>${escapeHtml(card.short)}</em>${escapeHtml(card.summary)}
      </span>`).join('');
  }

  renderSplit(cards) {
    const metrics = cards.filter(card => card.id !== 'topProcesses');
    const processes = cards.find(card => card.id === 'topProcesses');

    const top = `<div class="monitor-strip">${metrics.length
      ? this.chips(metrics)
      : emptyState(t('noMetricPanels'))}</div>`;

    const bottom = processes
      ? this.cardHtml(processes)
      : `<article class="monitor-card"><h4>${escapeHtml(t('processDockTitle'))}</h4>
           ${emptyState(t('enableTopProcesses'))}</article>`;
    return top + bottom;
  }

  renderTicker(cards) {
    return `<div class="monitor-strip monitor-ticker">${this.chips(cards)}</div>`;
  }
}
