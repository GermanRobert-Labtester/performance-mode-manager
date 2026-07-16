// The GUI's Correlated Event Timeline: a canvas overlay of CPU/RAM/GPU/temp
// history with kernel/system log events marked at their timestamp, plus an
// always-rendered text list of detected spikes and their nearby events so
// screen-reader/no-color users get the same information non-visually.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { storageParse, storageSetJson } from './storage.js';
import { MetricHistoryBuffer } from '../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../shared/monitoring/timeline-correlation.js';

const STORAGE_KEY = 'timelineSettings';
// GUI's stats poll is a fixed 2000ms constant (gui-renderer.js's
// STATS_POLL_INTERVAL_MS) with no per-tab speed-up, so 1s resolution isn't
// achievable without a second poll loop — see the design doc for why that
// tradeoff was made deliberately rather than added here.
const WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000];
const RESOLUTION_OPTIONS_MS = [2000, 5000, 10000];
const DEFAULT_WINDOW_MS = WINDOW_OPTIONS_MS[0];
const DEFAULT_RESOLUTION_MS = RESOLUTION_OPTIONS_MS[0];
const TEMP_DOMAIN_MAX = 120;
const CHART_METRICS = ['cpu', 'ram', 'gpu', 'temp'];

function loadSettings() {
  const saved = storageParse(STORAGE_KEY, null);
  return {
    windowMs: WINDOW_OPTIONS_MS.includes(saved?.windowMs) ? saved.windowMs : DEFAULT_WINDOW_MS,
    resolutionMs: RESOLUTION_OPTIONS_MS.includes(saved?.resolutionMs) ? saved.resolutionMs : DEFAULT_RESOLUTION_MS
  };
}

function readColor(varName, fallback) {
  const value = getComputedStyle(document.body).getPropertyValue(varName).trim();
  return value || fallback;
}

export class TimelineView {
  constructor({ getKernelEvents }) {
    this.getKernelEvents = getKernelEvents;
    const { windowMs, resolutionMs } = loadSettings();
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.history = new MetricHistoryBuffer({ windowMs, resolutionMs });
    this.events = [];
    this.availability = { available: true, source: null, reason: null };
    this.root = null;
    this.canvas = null;
    this.listeners = null;
    this.lastEventListHtml = '';
  }

  mount() {
    this.root = document.getElementById('timeline-content');
    if (!this.root) return;
    this.root.innerHTML = this.controlsHtml() + `
      <canvas id="timeline-canvas" class="timeline-canvas" width="760" height="220"
        role="img" aria-label="${escapeHtml(t('timelineChartLabel'))}"></canvas>
      <div id="timeline-notice" class="timeline-notice" role="status" aria-live="polite" hidden></div>
      <ul id="timeline-events" class="timeline-events" aria-live="polite"></ul>`;
    this.canvas = this.root.querySelector('#timeline-canvas');
    this.listeners = new AbortController();
    this.root.querySelector('#timeline-window').addEventListener('change', (e) => {
      this.applyWindowChange(Number(e.target.value));
    }, { signal: this.listeners.signal });
    this.root.querySelector('#timeline-resolution').addEventListener('change', (e) => {
      this.applyResolutionChange(Number(e.target.value));
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.canvas = null;
  }

  controlsHtml() {
    const windowOption = ms =>
      `<option value="${ms}" ${ms === this.windowMs ? 'selected' : ''}>${Math.round(ms / 60000)} min</option>`;
    const resolutionOption = ms =>
      `<option value="${ms}" ${ms === this.resolutionMs ? 'selected' : ''}>${Math.round(ms / 1000)}s</option>`;
    // Text labels, not just colored swatches, so the legend itself doesn't
    // become a color-only signal — same rule the rest of this feature follows.
    const legendItem = (varName, labelKey) =>
      `<span class="timeline-legend-item">
         <span class="timeline-legend-swatch" style="background: var(${varName})"></span>
         ${escapeHtml(t(labelKey))}
       </span>`;
    return `
      <div class="timeline-controls">
        <label class="monitor-control">${escapeHtml(t('timelineWindow'))}
          <select id="timeline-window" class="monitor-select">${WINDOW_OPTIONS_MS.map(windowOption).join('')}</select>
        </label>
        <label class="monitor-control">${escapeHtml(t('timelineResolution'))}
          <select id="timeline-resolution" class="monitor-select">${RESOLUTION_OPTIONS_MS.map(resolutionOption).join('')}</select>
        </label>
      </div>
      <div class="timeline-legend">
        ${legendItem('--timeline-cpu', 'cpu')}
        ${legendItem('--timeline-ram', 'ram')}
        ${legendItem('--timeline-gpu', 'gpu')}
        ${legendItem('--timeline-temp', 'temperature')}
      </div>`;
  }

  applyWindowChange(windowMs) {
    if (!WINDOW_OPTIONS_MS.includes(windowMs)) return;
    this.windowMs = windowMs;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
  }

  applyResolutionChange(resolutionMs) {
    if (!RESOLUTION_OPTIONS_MS.includes(resolutionMs)) return;
    this.resolutionMs = resolutionMs;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
  }

  // Called by gui-renderer.js's existing stats-poll loop with the same
  // `stats` object it already fetched for the top-level quick-glance bar —
  // no second poll timer is introduced for this feature.
  recordStats(stats) {
    this.history.recordSample(stats);
  }

  async refreshEvents() {
    try {
      const result = await this.getKernelEvents(this.windowMs);
      this.availability = result?.availability ?? { available: false, source: null, reason: 'unknown' };
      this.events = Array.isArray(result?.events) ? result.events : [];
    } catch (error) {
      console.warn('Timeline kernel events fetch failed:', error);
      this.availability = { available: false, source: null, reason: 'unknown' };
      this.events = [];
    }
  }

  correlatedSpikes() {
    const spikes = CHART_METRICS.flatMap(metric => this.history.detectSpikes(metric));
    return correlateSpikes(spikes, this.events);
  }

  render() {
    if (!this.root) return;
    this.renderNotice();
    this.renderCanvas();
    this.renderEventList();
  }

  renderNotice() {
    const notice = this.root.querySelector('#timeline-notice');
    if (!notice) return;
    if (this.availability.available) {
      notice.hidden = true;
      notice.textContent = '';
      return;
    }
    notice.hidden = false;
    const reasonKey = this.availability.reason === 'permission-denied'
      ? 'timelineLogPermissionDenied'
      : this.availability.reason === 'no-systemd'
        ? 'timelineLogNoSystemd'
        : 'timelineLogUnavailable';
    notice.textContent = t(reasonKey);
  }

  renderCanvas() {
    if (!this.canvas || typeof this.canvas.getContext !== 'function') return;
    const ctx = this.canvas.getContext('2d');
    const { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);

    const now = Date.now();
    const startTime = now - this.windowMs;
    const scaleX = timestamp => ((timestamp - startTime) / this.windowMs) * width;
    const scalePercentY = value => height - (Math.min(100, Math.max(0, value)) / 100) * height;
    const scaleTempY = value => height - (Math.min(TEMP_DOMAIN_MAX, Math.max(0, value)) / TEMP_DOMAIN_MAX) * height;

    const metricColors = {
      cpu: readColor('--timeline-cpu', '#4f9dff'),
      ram: readColor('--timeline-ram', '#ff9f4f'),
      gpu: readColor('--timeline-gpu', '#7fd858'),
      temp: readColor('--timeline-temp', '#ff5f7f')
    };
    const severityColors = {
      critical: readColor('--danger', '#e53935'),
      error: readColor('--danger', '#e53935'),
      warning: readColor('--warning', '#f57c00'),
      info: readColor('--text-secondary', '#8a8f98')
    };

    for (const metric of ['cpu', 'ram', 'gpu']) {
      this.drawSeries(ctx, this.history.getSeries(metric), scaleX, scalePercentY, metricColors[metric]);
    }
    this.drawSeries(ctx, this.history.getSeries('temp'), scaleX, scaleTempY, metricColors.temp);

    const correlated = this.correlatedSpikes().filter(spike => spike.relatedEvents.length > 0);
    for (const spike of correlated) {
      const x = scaleX(spike.timestamp);
      ctx.fillStyle = readColor('--danger-tint', 'rgba(229, 57, 53, 0.15)');
      ctx.fillRect(x - 4, 0, 8, height);
    }

    for (const event of this.events) {
      const x = scaleX(event.timestamp);
      if (x < 0 || x > width) continue;
      ctx.strokeStyle = severityColors[event.severity] ?? severityColors.info;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }

  drawSeries(ctx, points, scaleX, scaleY, color) {
    if (points.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((point, index) => {
      const x = scaleX(point.timestamp);
      const y = scaleY(point.value);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  renderEventList() {
    const list = this.root.querySelector('#timeline-events');
    if (!list) return;
    const correlated = this.correlatedSpikes().filter(spike => spike.relatedEvents.length > 0);
    const html = correlated.length === 0
      ? `<li class="timeline-event-empty">${escapeHtml(t('timelineNoCorrelatedEvents'))}</li>`
      : correlated.map(spike => {
        const time = new Date(spike.timestamp).toLocaleTimeString();
        const related = spike.relatedEvents.map(event =>
          `<li class="timeline-related-event timeline-severity-${escapeHtml(event.severity)}">
             ${escapeHtml(event.subsystemLabel)}: ${escapeHtml(event.message)}
           </li>`).join('');
        return `<li class="timeline-spike">
          <div class="timeline-spike-header">${escapeHtml(time)} — ${escapeHtml(spike.metric.toUpperCase())} ${escapeHtml(t('timelineSpikeTo'))} ${spike.value.toFixed(0)}</div>
          <ul class="timeline-related-events">${related}</ul>
        </li>`;
      }).join('');
    // Skip the DOM write (and the aria-live announcement it would trigger)
    // when nothing actually changed since the last poll tick.
    if (html === this.lastEventListHtml) return;
    this.lastEventListHtml = html;
    list.innerHTML = html;
  }
}