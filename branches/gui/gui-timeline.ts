// The GUI's Correlated Event Timeline: a canvas overlay of CPU/RAM/GPU/temp
// history with kernel/system log events marked at their timestamp, plus an
// always-rendered text list of detected spikes and their nearby events so
// screen-reader/no-color users get the same information non-visually.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { warn as logWarn } from './log.js';
import { storageParse, storageSetJson } from './storage.js';
import { correlateSpikes } from '../shared/monitoring/timeline-correlation.js';

import {
  MetricHistoryBuffer,
  type MetricPoint,
  type MetricSpike,
} from '../shared/monitoring/metric-history.js';
import {
  CHART_METRICS,
  RESOLUTION_OPTIONS_MS,
  STORAGE_KEY,
  TEMP_DOMAIN_MAX,
  WINDOW_OPTIONS_MS,
  isResolutionMs,
  isWindowMs,
  loadSettings,
  parseKernelEventsResult,
  readColor,
} from './gui-timeline-parse.js';
import type {
  EventAvailability,
  EventSeverity,
  KernelEvent,
  TimelineResolutionMs,
  TimelineViewOptions,
  TimelineWindowMs,
} from './gui-timeline-parse.js';

export {
  parseTimelineSettings,
  parseKernelEventsResult,
} from './gui-timeline-parse.js';
export type {
  TimelineSettings,
} from './gui-timeline-parse.js';

export class TimelineView {
  readonly getKernelEvents: TimelineViewOptions['getKernelEvents'];
  windowMs: TimelineWindowMs;
  resolutionMs: TimelineResolutionMs;
  readonly history: MetricHistoryBuffer;
  events: KernelEvent[];
  availability: EventAvailability;
  root: HTMLElement | null;
  canvas: HTMLCanvasElement | null;
  listeners: AbortController | null;
  lastEventListHtml: string;
  refreshVersion: number;

  constructor({ getKernelEvents }: TimelineViewOptions) {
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
    this.refreshVersion = 0;
  }

  mount(): void {
    this.root = document.getElementById('timeline-content');
    if (!this.root) return;
    this.lastEventListHtml = '';
    this.root.innerHTML = this.controlsHtml() + `
      <canvas id="timeline-canvas" class="timeline-canvas" width="760" height="220"
        role="img" aria-label="${escapeHtml(t('timelineChartLabel'))}"></canvas>
      <div id="timeline-notice" class="timeline-notice" role="status" aria-live="polite" hidden></div>
      <ul id="timeline-events" class="timeline-events" aria-live="polite"></ul>`;
    this.canvas = this.root.querySelector<HTMLCanvasElement>('#timeline-canvas');
    const windowSelect = this.root.querySelector<HTMLSelectElement>('#timeline-window');
    const resolutionSelect = this.root.querySelector<HTMLSelectElement>('#timeline-resolution');
    if (!windowSelect || !resolutionSelect || !this.canvas) return;
    this.listeners = new AbortController();
    windowSelect.addEventListener('change', (event) => {
      const target = event.target;
      if (target instanceof HTMLSelectElement) this.applyWindowChange(Number(target.value));
    }, { signal: this.listeners.signal });
    resolutionSelect.addEventListener('change', (event) => {
      const target = event.target;
      if (target instanceof HTMLSelectElement) this.applyResolutionChange(Number(target.value));
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.refreshVersion += 1;
    this.root = null;
    this.canvas = null;
    this.lastEventListHtml = '';
  }

  controlsHtml(): string {
    const windowOption = (ms: TimelineWindowMs): string =>
      `<option value="${ms}" ${ms === this.windowMs ? 'selected' : ''}>${Math.round(ms / 60000)} min</option>`;
    const resolutionOption = (ms: TimelineResolutionMs): string =>
      `<option value="${ms}" ${ms === this.resolutionMs ? 'selected' : ''}>${Math.round(ms / 1000)}s</option>`;
    // Text labels, not just colored swatches, so the legend itself doesn't
    // become a color-only signal — same rule the rest of this feature follows.
    const legendItem = (variableName: string, labelKey: string): string =>
      `<span class="timeline-legend-item">
         <span class="timeline-legend-swatch" style="background: var(${variableName})"></span>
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

  applyWindowChange(value: number): void {
    if (!isWindowMs(value)) return;
    this.windowMs = value;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
    void this.refreshEvents().then(() => this.render()).catch((error: unknown) => logWarn('Timeline refresh failed:', error));
  }

  applyResolutionChange(value: number): void {
    if (!isResolutionMs(value)) return;
    this.resolutionMs = value;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
  }

  // Called by gui-renderer.js's existing stats-poll loop with the same stats
  // object it already fetched for the top-level quick-glance bar.
  recordStats(stats: unknown): void {
    this.history.recordSample(stats);
  }

  async refreshEvents(): Promise<void> {
    const version = ++this.refreshVersion;
    try {
      const result = parseKernelEventsResult(await this.getKernelEvents(this.windowMs));
      if (version !== this.refreshVersion || !this.root) return;
      this.availability = result.availability;
      this.events = result.events;
    } catch (error) {
      logWarn('Timeline kernel events fetch failed:', error);
      if (version !== this.refreshVersion || !this.root) return;
      this.availability = { available: false, source: null, reason: 'unknown' };
      this.events = [];
    }
  }

  correlatedSpikes(): Array<MetricSpike & { readonly relatedEvents: KernelEvent[] }> {
    const spikes = CHART_METRICS.flatMap(metric => this.history.detectSpikes(metric));
    return correlateSpikes(spikes, this.events);
  }

  render(): void {
    if (!this.root) return;
    this.renderNotice();
    this.renderCanvas();
    this.renderEventList();
  }

  renderNotice(): void {
    const notice = this.root?.querySelector<HTMLElement>('#timeline-notice');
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

  renderCanvas(): void {
    if (!this.canvas) return;
    const context = this.canvas.getContext('2d');
    if (!context) return;
    const { width, height } = this.canvas;
    context.clearRect(0, 0, width, height);

    const now = Date.now();
    const startTime = now - this.windowMs;
    const scaleX = (timestamp: number): number => ((timestamp - startTime) / this.windowMs) * width;
    const scalePercentY = (value: number): number => height - (Math.min(100, Math.max(0, value)) / 100) * height;
    const scaleTempY = (value: number): number => height - (Math.min(TEMP_DOMAIN_MAX, Math.max(0, value)) / TEMP_DOMAIN_MAX) * height;

    const metricColors: Readonly<Record<'cpu' | 'ram' | 'gpu' | 'temp', string>> = {
      cpu: readColor('--timeline-cpu', '#4f9dff'),
      ram: readColor('--timeline-ram', '#ff9f4f'),
      gpu: readColor('--timeline-gpu', '#7fd858'),
      temp: readColor('--timeline-temp', '#ff5f7f'),
    };
    const severityColors: Readonly<Record<EventSeverity, string>> = {
      critical: readColor('--danger', '#e53935'),
      error: readColor('--danger', '#e53935'),
      warning: readColor('--warning', '#f57c00'),
      info: readColor('--text-secondary', '#8a8f98'),
    };

    for (const metric of ['cpu', 'ram', 'gpu'] as const) {
      this.drawSeries(context, this.history.getSeries(metric), scaleX, scalePercentY, metricColors[metric]);
    }
    this.drawSeries(context, this.history.getSeries('temp'), scaleX, scaleTempY, metricColors.temp);

    const correlated = this.correlatedSpikes().filter(spike => spike.relatedEvents.length > 0);
    for (const spike of correlated) {
      const x = scaleX(spike.timestamp);
      context.fillStyle = readColor('--danger-tint', 'rgba(229, 57, 53, 0.15)');
      context.fillRect(x - 4, 0, 8, height);
    }

    for (const event of this.events) {
      const x = scaleX(event.timestamp);
      if (x < 0 || x > width) continue;
      context.strokeStyle = severityColors[event.severity];
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.stroke();
    }
  }

  drawSeries(
    context: CanvasRenderingContext2D,
    points: readonly MetricPoint[],
    scaleX: (timestamp: number) => number,
    scaleY: (value: number) => number,
    color: string,
  ): void {
    if (points.length < 2) return;
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    points.forEach((point, index) => {
      const x = scaleX(point.timestamp);
      const y = scaleY(point.value);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  }

  renderEventList(): void {
    const list = this.root?.querySelector<HTMLElement>('#timeline-events');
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
