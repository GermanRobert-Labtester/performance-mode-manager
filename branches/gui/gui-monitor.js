// The GUI's System Monitor: the same fields, styles, layouts and process views
// as the TUI, but expressed the way a browser wants them.
//
// The split of responsibility: JavaScript decides *which* cards exist and, for
// the single-panel layouts, which one is showing. Everything about how they look
// and arrange — columns, borders, bar glyphs, weights, the accent — is CSS,
// driven by the data-* attributes set on the monitor root. That is why adding a
// style here is a palette entry plus a CSS rule, not a new render path.

import {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND, SINGLE_PANEL_LAYOUTS
} from '../shared/monitor-config.js';
import {
  MONITOR_STYLES, STYLE_IDS, getStyle, isAccentOverridden
} from '../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW } from '../shared/process-views.js';
import { formatBytes, formatBytesPerSec, formatUptime } from '../shared/format.js';
import { escapeHtml, bar, truncate } from './gui-dom.js';
import { renderProcessPanel, renderProcessModes } from './gui-processes.js';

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

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved === 'object') {
      return {
        ...defaults,
        ...saved,
        fields: { ...defaults.fields, ...(saved.fields ?? {}) },
        // Anything unrecognised (a renamed style, a hand-edited value) falls
        // back rather than leaving the monitor in a state it can't render.
        style: STYLE_IDS.includes(saved.style) ? saved.style : defaults.style,
        layout: MONITOR_LAYOUT_IDS.includes(saved.layout) ? saved.layout : defaults.layout,
        legend: LEGEND_POSITIONS.includes(saved.legend) ? saved.legend : defaults.legend,
        processView: PROCESS_VIEW_IDS.includes(saved.processView)
          ? saved.processView
          : defaults.processView
      };
    }

    // Carry across the field choices made in the 4-field version rather than
    // silently resetting them.
    const legacy = JSON.parse(localStorage.getItem(LEGACY_FIELDS_KEY));
    if (legacy && typeof legacy === 'object') {
      return { ...defaults, fields: { ...defaults.fields, ...legacy } };
    }
  } catch (e) {
    // Corrupt or absent; the defaults are fine.
  }
  return defaults;
}

// --- Field cards -------------------------------------------------------------
// Each returns { id, title, html, summary }. The summary is the condensed form
// Split View and Ticker use, so those layouts never re-derive anything.

const row = (label, value) =>
  `<div class="monitor-stat-row"><span>${label}</span><span>${value}</span></div>`;

const empty = message => `<p class="custom-empty">${escapeHtml(message)}</p>`;

const CARDS = {
  perCoreCpu(stats) {
    const cores = stats.perCoreCpu ?? [];
    const html = cores.length === 0
      ? empty('No per-core data available.')
      : `<div class="monitor-core-grid">${cores.map((pct, i) => `
          <div class="monitor-core">
            <span>Core ${i}</span>${bar(pct)}<span>${pct.toFixed(0)}%</span>
          </div>`).join('')}</div>`;
    const peak = cores.length ? Math.max(...cores) : 0;
    return { title: 'Per-Core CPU Usage', html, summary: `${cores.length} cores, peak ${peak.toFixed(0)}%` };
  },

  disk(stats) {
    const d = stats.disk;
    if (!d) return { title: 'Root Disk (/)', html: empty('Disk stats unavailable.'), summary: 'disk n/a' };
    return {
      title: 'Root Disk (/)',
      html: bar(d.usedPercent)
        + row('Used', `${d.usedPercent.toFixed(1)}%`)
        + row('Used / Total', `${formatBytes(d.used)} / ${formatBytes(d.total)}`),
      summary: `disk ${d.usedPercent.toFixed(0)}%`
    };
  },

  network(stats) {
    const net = stats.network ?? { rxBytesPerSec: 0, txBytesPerSec: 0 };
    return {
      title: 'Network Throughput',
      html: row('▼ Download', formatBytesPerSec(net.rxBytesPerSec))
        + row('▲ Upload', formatBytesPerSec(net.txBytesPerSec)),
      summary: `↓${formatBytesPerSec(net.rxBytesPerSec)} ↑${formatBytesPerSec(net.txBytesPerSec)}`
    };
  },

  uptime(stats) {
    const load = stats.loadAvg ?? { one: 0, five: 0, fifteen: 0 };
    return {
      title: 'Uptime & Load Average',
      html: row('Uptime', formatUptime(stats.uptime))
        + row('Load (1m / 5m / 15m)',
          `${load.one.toFixed(2)} / ${load.five.toFixed(2)} / ${load.fifteen.toFixed(2)}`),
      summary: `up ${formatUptime(stats.uptime)}, load ${load.one.toFixed(2)}`
    };
  },

  cpuDetails(stats) {
    const cd = stats.cpuDetails ?? {};
    const parts = [];
    if (cd.modelName) parts.push(row('Model', escapeHtml(cd.modelName)));
    if (cd.coreCount != null) parts.push(row('Cores', `${cd.coreCount} logical`));
    if (cd.governor) parts.push(row('Governor', `<span class="pill">${escapeHtml(cd.governor)}</span>`));
    if (cd.curFreqMhz != null) {
      const ghz = mhz => (mhz / 1000).toFixed(2);
      parts.push(row('Frequency', `${ghz(cd.curFreqMhz)} GHz`
        + ` <small>(min ${cd.minFreqMhz ? ghz(cd.minFreqMhz) : '?'}`
        + ` / max ${cd.maxFreqMhz ? ghz(cd.maxFreqMhz) : '?'})</small>`));
    }
    if (cd.turbo != null) {
      parts.push(row('Turbo', cd.turbo
        ? '<span class="pill pill-on">Enabled</span>'
        : '<span class="pill pill-off">Disabled</span>'));
    }
    return {
      title: 'CPU Details',
      html: parts.length ? parts.join('') : empty('CPU details unavailable.'),
      summary: cd.curFreqMhz != null
        ? `${(cd.curFreqMhz / 1000).toFixed(1)}GHz ${cd.governor ?? ''}`.trim()
        : 'cpu n/a'
    };
  },

  memDetails(stats) {
    const md = stats.memDetails;
    if (!md) return { title: 'Memory Breakdown', html: empty('Memory stats unavailable.'), summary: 'mem n/a' };

    const usedPct = md.total > 0 ? (md.used / md.total) * 100 : 0;
    let html = bar(usedPct)
      + row('Used / Total', `${formatBytes(md.used)} / ${formatBytes(md.total)}`)
      + row('Available', formatBytes(md.available))
      + row('Cached / Buffers', `${formatBytes(md.cached)} / ${formatBytes(md.buffers)}`);

    if (md.swapTotal > 0) {
      html += bar((md.swapUsed / md.swapTotal) * 100)
        + row('Swap Used / Total', `${formatBytes(md.swapUsed)} / ${formatBytes(md.swapTotal)}`);
    } else {
      html += row('Swap', 'none');
    }
    return { title: 'Memory Breakdown', html, summary: `ram ${usedPct.toFixed(0)}%` };
  },

  allDisks(stats) {
    const disks = stats.allDisks ?? [];
    if (disks.length === 0) {
      return { title: 'All Filesystems', html: empty('No real filesystems found.'), summary: 'no disks' };
    }
    const html = disks.map(d => `
      <div class="monitor-disk">
        <span class="monitor-disk-name" title="${escapeHtml(d.target)}">${escapeHtml(truncate(d.target, 22))}</span>
        ${bar(d.usedPercent)}
        <span class="monitor-disk-size">${formatBytes(d.usedBytes)} / ${formatBytes(d.sizeBytes)}</span>
      </div>`).join('');
    return { title: 'All Filesystems', html, summary: `${disks.length} filesystems` };
  },

  battery(stats) {
    const bat = stats.battery;
    if (!bat) {
      return { title: 'Battery', html: empty('No battery detected (desktop system).'), summary: 'no battery' };
    }
    let html = row('Status', `<span class="pill">${escapeHtml(bat.status)}</span>`);
    if (bat.capacity != null) html = bar(bat.capacity) + html + row('Charge', `${bat.capacity}%`);
    if (bat.timeRemainingMin != null) {
      const hours = Math.floor(bat.timeRemainingMin / 60);
      const mins = bat.timeRemainingMin % 60;
      html += row(bat.status === 'Charging' ? 'Time to full' : 'Time left', `${hours}h ${mins}m`);
    }
    if (bat.powerNowW != null) html += row('Power draw', `${bat.powerNowW.toFixed(2)} W`);
    return {
      title: 'Battery',
      html,
      summary: bat.capacity != null ? `batt ${bat.capacity}% ${bat.status}` : `batt ${bat.status}`
    };
  },

  topProcesses(stats, { processView }) {
    const procs = stats.topProcesses ?? [];
    return {
      title: 'Top Processes',
      html: `<div class="monitor-process-modes">${renderProcessModes(processView)}</div>`
        + `<div class="monitor-process-list">${renderProcessPanel(procs, processView)}</div>`,
      summary: procs.length ? `${procs.length} tracked` : 'no procs'
    };
  },

  sysInfo(stats) {
    const si = stats.sysInfo ?? {};
    const parts = [];
    if (si.distro) parts.push(row('OS', escapeHtml(si.distro)));
    if (si.kernel) parts.push(row('Kernel', escapeHtml(si.kernel)));
    if (si.arch) parts.push(row('Architecture', escapeHtml(si.arch)));
    if (si.hostname) parts.push(row('Host', escapeHtml(si.hostname)));
    return {
      title: 'System Information',
      html: parts.length ? parts.join('') : empty('System info unavailable.'),
      summary: si.hostname ?? 'system'
    };
  }
};

export class MonitorView {
  constructor({ getStats, onKill }) {
    this.getStats = getStats;
    this.onKill = onKill;
    this.settings = loadSettings();
    this.stats = null;
  }

  save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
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
    new MutationObserver(() => this.applyAttributes())
      .observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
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
          <label for="monitor-style">Style</label>
          <select id="monitor-style" class="monitor-select">${styleOptions}</select>
          <small class="monitor-accent-note" id="monitor-accent-note"></small>
        </div>
        <div class="monitor-control">
          <label for="monitor-layout">Layout</label>
          <select id="monitor-layout" class="monitor-select">${layoutOptions}</select>
        </div>
        <div class="monitor-control">
          <label>Key legend</label>
          <div class="seg">
            <button type="button" class="seg-btn" data-legend-option="top">Top</button>
            <button type="button" class="seg-btn" data-legend-option="side">Side</button>
          </div>
        </div>
        <div class="monitor-control">
          <label>Text</label>
          <div class="seg">
            <button type="button" class="seg-btn" data-monitor-toggle="bold" title="Bold headings">Bold</button>
            <button type="button" class="seg-btn" data-monitor-toggle="underline" title="Underline headings">Underline</button>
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

    root.querySelectorAll('[data-monitor-field]').forEach(box => {
      const id = box.dataset.monitorField;
      box.checked = !!this.settings.fields[id];
      box.addEventListener('change', () => {
        this.settings.fields[id] = box.checked;
        this.save();
        this.refresh();
      });
    });

    const style = document.getElementById('monitor-style');
    if (style) {
      style.value = this.settings.style;
      style.addEventListener('change', () => {
        this.settings.style = style.value;
        this.save();
        this.applyAttributes();
        this.render();
      });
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
      });
    }

    root.querySelectorAll('[data-legend-option]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.settings.legend = btn.dataset.legendOption;
        this.save();
        this.applyAttributes();
      });
    });

    root.querySelectorAll('[data-monitor-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.monitorToggle;
        this.settings[key] = !this.settings[key];
        this.save();
        this.applyAttributes();
      });
    });

    // Delegated: the panel is re-rendered on every tick, so binding to the
    // buttons themselves would leak listeners and go stale immediately.
    const content = document.getElementById('monitor-content');
    content?.addEventListener('click', (event) => {
      const viewBtn = event.target.closest('[data-process-view]');
      if (viewBtn) {
        this.settings.processView = viewBtn.dataset.processView;
        this.save();
        this.render();
        return;
      }
      const navBtn = event.target.closest('[data-panel-index]');
      if (navBtn) {
        this.settings.focusIndex = Number(navBtn.dataset.panelIndex);
        this.save();
        this.render();
        return;
      }
      const killBtn = event.target.closest('[data-action="kill"]');
      if (killBtn) this.onKill?.(killBtn.dataset.pid);
    });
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
      btn.classList.toggle('active', btn.dataset.legendOption === this.settings.legend);
    });
    root.querySelectorAll('[data-monitor-toggle]').forEach(btn => {
      btn.classList.toggle('active', !!this.settings[btn.dataset.monitorToggle]);
    });

    // Tell the user when a style's signature color has stood down, otherwise
    // picking "Matrix Rain" on the Paper theme just looks broken.
    const note = document.getElementById('monitor-accent-note');
    if (note) {
      const themeKey = document.body.getAttribute('data-theme');
      const overridden = isAccentOverridden(getStyle(this.settings.style), themeKey);
      note.textContent = overridden ? 'Using theme accent on this theme' : '';
    }
  }

  // --- Rendering --------------------------------------------------------------

  async refresh() {
    const container = document.getElementById('monitor-content');
    if (!container) return;

    if (!this.anyFieldEnabled()) {
      this.stats = null;
      container.innerHTML = '<div class="loading">Enable parameters to see live data…</div>';
      return;
    }

    try {
      this.stats = await this.getStats();
    } catch (e) {
      container.innerHTML = '<div class="loading">Failed to load extended stats.</div>';
      return;
    }
    this.render();
  }

  buildCards() {
    if (!this.stats) return [];
    return MONITOR_FIELDS
      .filter(field => this.settings.fields[field.id])
      .map(field => ({
        id: field.id,
        short: field.short,
        ...CARDS[field.id](this.stats, { processView: this.settings.processView })
      }));
  }

  render() {
    const container = document.getElementById('monitor-content');
    if (!container) return;
    if (!this.anyFieldEnabled()) {
      container.innerHTML = '<div class="loading">Enable parameters to see live data…</div>';
      return;
    }

    const cards = this.buildCards();
    if (cards.length === 0) {
      container.innerHTML = '<div class="loading">Collecting system data…</div>';
      return;
    }

    const layout = this.settings.layout;
    this.settings.focusIndex = Math.min(this.settings.focusIndex, cards.length - 1);
    container.innerHTML = SINGLE_PANEL_LAYOUTS.has(layout)
      ? this.renderSinglePanel(cards, layout)
      : layout === 'split' ? this.renderSplit(cards)
      : layout === 'ticker' ? this.renderTicker(cards)
      : cards.map(card => this.cardHtml(card)).join('');
  }

  cardHtml(card) {
    return `
      <article class="monitor-card" data-field="${card.id}">
        <h4>${escapeHtml(card.title)}</h4>
        ${card.html}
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
        <nav class="monitor-focus-nav">
          <button type="button" class="seg-btn" data-panel-index="${prev}" aria-label="Previous panel">←</button>
          <span>${escapeHtml(current.title)} · ${index + 1} of ${cards.length}</span>
          <button type="button" class="seg-btn" data-panel-index="${next}" aria-label="Next panel">→</button>
        </nav>
        ${this.cardHtml(current)}`;
    }

    const nav = cards.map((card, i) => `
      <button type="button"
              class="monitor-nav-item${i === index ? ' active' : ''}"
              data-panel-index="${i}"
              aria-pressed="${i === index}">${escapeHtml(card.title)}</button>`).join('');
    return `<nav class="monitor-nav">${nav}</nav>${this.cardHtml(current)}`;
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
      : '<span class="custom-empty">No metric panels enabled.</span>'}</div>`;

    const bottom = processes
      ? this.cardHtml(processes)
      : `<article class="monitor-card"><h4>Processes</h4>
           ${empty('Enable “Top Processes” to dock the process list here.')}</article>`;
    return top + bottom;
  }

  renderTicker(cards) {
    return `<div class="monitor-strip monitor-ticker">${this.chips(cards)}</div>`;
  }
}
