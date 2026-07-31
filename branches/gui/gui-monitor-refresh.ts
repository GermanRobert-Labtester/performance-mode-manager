// Monitor refresh + card build helpers for MonitorView.
import { loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import {
  CARDS,
  MONITOR_FIELDS,
  parseKernelEvents,
  parseMonitorStats,
  renderProcessListOnly,
  syncProcessModeButtons,
} from './gui-monitor-parse.js';
import type {
  MetricSample,
  MonitorCard,
  MonitorSettings,
  MonitorStats,
} from './gui-monitor-parse.js';
import type { CorrelationEvent } from '../shared/monitoring/correlate.js';

export type MonitorRefreshHost = {
  settings: MonitorSettings;
  stats: MonitorStats | null;
  kernelEvents: CorrelationEvent[];
  metricHistory: MetricSample[];
  pointerActive: boolean;
  pendingRender: boolean;
  getStats: () => Promise<unknown>;
  getKernelEvents?: ((windowMs: number) => Promise<unknown>) | null;
  anyFieldEnabled(): boolean;
  recordMetricSample(stats: MonitorStats | null): void;
  render(): void;
};

export async function performMonitorRefresh(host: MonitorRefreshHost): Promise<void> {
  const container = document.getElementById('monitor-content');
  if (!container) return;

  if (!host.anyFieldEnabled()) {
    host.stats = null;
    container.innerHTML = loadingState(t('enableParameters'));
    return;
  }

  if (!host.stats) {
    container.innerHTML = loadingState(t('loadingMonitor'), { skeleton: true });
  }

  try {
    const eventsPromise = host.getKernelEvents
      ? host.getKernelEvents(300_000).catch(() => null)
      : Promise.resolve(null);
    const [statsPayload, kernelPayload] = await Promise.all([host.getStats(), eventsPromise]);
    const stats = parseMonitorStats(statsPayload);
    if (!stats) throw new TypeError('Monitor returned an invalid statistics payload');
    host.stats = stats;
    host.kernelEvents = parseKernelEvents(kernelPayload);
    host.recordMetricSample(host.stats);
  } catch (e) {
    logWarn('Extended stats fetch failed:', e);
    container.innerHTML = loadingState(t('extendedStatsFailed'), { error: true });
    return;
  }
  if (host.pointerActive) {
    host.pendingRender = true;
    return;
  }
  host.render();
}

export function buildMonitorCards(host: MonitorRefreshHost): MonitorCard[] {
  if (!host.stats) return [];
  const cards: MonitorCard[] = [];
  for (const field of MONITOR_FIELDS) {
    if (!host.settings.fields[field.id]) continue;
    const builder = CARDS[field.id];
    try {
      cards.push({
        id: field.id,
        short: field.short,
        ...builder(host.stats, { processView: host.settings.processView }),
      });
    } catch (error) {
      logWarn(`Monitor card "${field.id}" failed:`, error);
    }
  }
  return cards;
}

export function updateTopProcessesCard(
  host: MonitorRefreshHost,
  article: Element,
): boolean {
  const modes = article.querySelector<HTMLElement>('.monitor-process-modes');
  const list = article.querySelector<HTMLElement>('.monitor-process-list');
  if (!modes || !list) return false;
  syncProcessModeButtons(modes, host.settings.processView);
  list.innerHTML = renderProcessListOnly(
    host.stats?.topProcesses ?? [],
    host.settings.processView,
  );
  return true;
}
