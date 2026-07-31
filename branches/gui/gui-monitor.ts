// The GUI's System Monitor: the same fields, styles, layouts and process views
// as the TUI, but expressed the way a browser wants them.
//
// The split of responsibility: JavaScript decides *which* cards exist and, for
// the single-panel layouts, which one is showing. Everything about how they look
// and arrange — columns, borders, bar glyphs, weights, the accent — is CSS,
// driven by the data-* attributes set on the monitor root. That is why adding a
// style here is a palette entry plus a CSS rule, not a new render path.

import {
  handleMonitorKeydown as runMonitorKeydown,
  updateValuesInPlace as runUpdateValuesInPlace,
} from './gui-monitor-interaction.js';
import {
  bindFieldToggles as bindFieldTogglesImpl,
  bindLegendAndText as bindLegendAndTextImpl,
  bindPointerAndHover as bindPointerAndHoverImpl,
  bindStyleAndLayout as bindStyleAndLayoutImpl,
  renderMonitorControls,
} from './gui-monitor-controls.js';
import {
  cardHtml as cardHtmlLayout,
  chips as chipsLayout,
  renderSinglePanel as renderSinglePanelLayout,
  renderSplit as renderSplitLayout,
  renderTicker as renderTickerLayout,
} from './gui-monitor-layout.js';
import {
  buildMonitorCards,
  performMonitorRefresh,
  updateTopProcessesCard as updateTopProcessesCardImpl,
} from './gui-monitor-refresh.js';
import { onCardHover as onCardHoverImpl } from './gui-monitor-hover.js';
import { handleMonitorClick as handleMonitorClickImpl } from './gui-monitor-click.js';
import { applyMonitorAttributes } from './gui-monitor-attrs.js';
import { renderMonitor } from './gui-monitor-render.js';

import { warn as logWarn } from './log.js';
import { escapeHtml, bar, loadingState, emptyState } from './gui-dom.js';
import { t } from './i18n.js';
import { storageParse, storageSetJson } from './storage.js';
import { throttle } from '../shared/perf/index.js';
import { correlateAtPoint, type CorrelationEvent } from '../shared/monitoring/correlate.js';
import { chartAccessibleSummary } from './a11y.js';
import {
  CARDS,
  MONITOR_FIELDS,
  MONITOR_FIELD_IDS,
  SINGLE_PANEL_LAYOUTS,
  STORAGE_KEY,
  asFieldId,
  asProcessView,
  getStyle,
  isAccentOverridden,
  loadSettings,
  parseKernelEvents,
  parseMonitorStats,
  renderProcessListOnly,
  syncProcessModeButtons,
} from './gui-monitor-parse.js';
import type {
  MetricSample,
  MonitorCard,
  MonitorLayoutId,
  MonitorSettings,
  MonitorStats,
  MonitorViewOptions,
} from './gui-monitor-parse.js';
export {
  parseMonitorStats,
  parseMonitorSettings,
} from './gui-monitor-parse.js';

export class MonitorView {
  readonly getStats: MonitorViewOptions['getStats'];
  readonly getKernelEvents: MonitorViewOptions['getKernelEvents'];
  readonly onKill: MonitorViewOptions['onKill'];
  private readonly onProcessViewChange: MonitorViewOptions['onProcessViewChange'];
  settings: MonitorSettings;
  stats: MonitorStats | null = null;
  pointerActive = false;
  pendingRender = false;
  renderFingerprint = '';
  private refreshPromise: Promise<void> | null = null;
  private refreshQueued = false;
  private bindAbort: AbortController | null = null;
  private themeObserver: MutationObserver | null = null;
  readonly throttledRender: ReturnType<typeof throttle>;
  readonly metricHistory: MetricSample[] = [];
  kernelEvents: CorrelationEvent[] = [];
  correlationTip: string | null = null;

  constructor({ getStats, onKill, onProcessViewChange, getKernelEvents }: MonitorViewOptions) {
    this.getStats = getStats;
    this.getKernelEvents = getKernelEvents;
    this.onKill = onKill;
    this.onProcessViewChange = onProcessViewChange;
    this.settings = loadSettings();
    // Coalesce rapid poll-driven re-renders (pointer-up + refresh race).
    this.throttledRender = throttle(() => this.render(), 80);
  }

  layoutFingerprint(): string {
    const fields = MONITOR_FIELD_IDS.filter(id => this.settings.fields[id]).join(',');
    return [
      this.settings.layout,
      this.settings.style,
      this.settings.processView,
      this.settings.focusIndex,
      fields
    ].join('|');
  }

  setProcessView(viewId: unknown): void {
    const resolved = asProcessView(viewId);
    if (!resolved || this.settings.processView === resolved) return;
    this.settings.processView = resolved;
    this.save();
    this.render();
  }

  save(): void {
    storageSetJson(STORAGE_KEY, this.settings);
  }

  get root(): HTMLElement | null {
    return document.getElementById('monitor');
  }

  anyFieldEnabled(): boolean {
    return MONITOR_FIELD_IDS.some(id => this.settings.fields[id]);
  }

  // --- Mounting ---------------------------------------------------------------

  mount(): void {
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

  destroy(): void {
    this.bindAbort?.abort();
    this.bindAbort = null;
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.throttledRender.cancel();
    this.refreshPromise = null;
    this.refreshQueued = false;
  }

  /**
   * PERF-02: coalesce window-resize reflows so sparkline/layout path math is
   * not recomputed on every mousemove during a drag.
   */
  onWindowResize(): void {
    this.throttledRender();
  }

  localize(): void {
    this.renderControls();
    this.bind();
    this.applyAttributes();
    this.renderFingerprint = '';
    this.render();
  }

  renderControls(): void {
    renderMonitorControls(this);
  }

  bindFieldToggles(signal: AbortSignal): void {
    bindFieldTogglesImpl(this, signal);
  }

  bindStyleAndLayout(signal: AbortSignal): void {
    bindStyleAndLayoutImpl(this, signal);
  }

  bindLegendAndText(signal: AbortSignal): void {
    bindLegendAndTextImpl(this, signal);
  }

  bindPointerAndHover(signal: AbortSignal): void {
    bindPointerAndHoverImpl(this, signal);
  }

  handleMonitorKeydown(event: KeyboardEvent): void {
    runMonitorKeydown(this, event);
  }


  onCardHover(event: Event): void {
    onCardHoverImpl(this, event);
  }

  applyProcessView(viewId: unknown): void {
    const resolved = asProcessView(viewId);
    if (!resolved || resolved === this.settings.processView) return;
    this.settings.processView = resolved;
    this.save();
    this.onProcessViewChange?.(resolved);
    this.renderFingerprint = '';
    this.render();
  }

  handleMonitorClick(event: MouseEvent): void {
    handleMonitorClickImpl(this, event);
  }

  bind(): void {
    const root = this.root;
    if (!root) return;
    this.bindAbort?.abort();
    this.bindAbort = new AbortController();
    const { signal } = this.bindAbort;
    window.addEventListener('resize', () => this.onWindowResize(), { signal });
    this.bindFieldToggles(signal);
    this.bindStyleAndLayout(signal);
    this.bindLegendAndText(signal);
    this.bindPointerAndHover(signal);
    const content = document.getElementById('monitor-content');
    content?.addEventListener('click', (event) => this.handleMonitorClick(event as MouseEvent), { signal });
    content?.addEventListener('keydown', (event) => {
      try {
        this.handleMonitorKeydown(event as KeyboardEvent);
      } catch (error) {
        logWarn('Monitor keyboard navigation failed:', error);
      }
    }, { signal });
  }


  applyAttributes(): void {
    applyMonitorAttributes(this);
  }

  // --- Rendering --------------------------------------------------------------

  recordMetricSample(stats: MonitorStats | null): void {
    if (!stats) return;
    const now = Date.now();
    const samples: Array<Omit<MetricSample, 'timestamp'>> = [
      { field: 'perCoreCpu', metricKey: 'cpu', value: stats.cpu },
      { field: 'memDetails', metricKey: 'ram', value: stats.ram },
    ];
    for (const sample of samples) {
      this.metricHistory.push({ ...sample, timestamp: now });
    }
    if (this.metricHistory.length > 120) this.metricHistory.splice(0, this.metricHistory.length - 120);
  }

  async refresh(): Promise<void> {
    if (this.refreshPromise) {
      this.refreshQueued = true;
      return this.refreshPromise;
    }
    this.refreshPromise = this.performRefresh();
    let refreshError: unknown = null;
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

  async performRefresh(): Promise<void> {
    await performMonitorRefresh(this);
  }

  buildCards(): MonitorCard[] {
    return buildMonitorCards(this);
  }

  updateTopProcessesCard(article: Element): boolean {
    return updateTopProcessesCardImpl(this, article);
  }

  updateValuesInPlace(cards: readonly MonitorCard[]): boolean {
    return runUpdateValuesInPlace(this, cards);
  }


  render(): void {
    renderMonitor(this);
  }

  cardHtml(card: MonitorCard): string {
    return cardHtmlLayout(card);
  }

  renderSinglePanel(cards: readonly MonitorCard[], layout: MonitorLayoutId): string {
    return renderSinglePanelLayout(cards, layout, this.settings.focusIndex);
  }

  chips(cards: readonly MonitorCard[]): string {
    return chipsLayout(cards);
  }

  renderSplit(cards: readonly MonitorCard[]): string {
    return renderSplitLayout(cards);
  }

  renderTicker(cards: readonly MonitorCard[]): string {
    return renderTickerLayout(cards);
  }
}
