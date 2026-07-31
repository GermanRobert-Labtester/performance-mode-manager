// Monitor card hover correlation tip.
import { correlateAtPoint, type CorrelationEvent } from '../shared/monitoring/correlate.js';
import { asFieldId } from './gui-monitor-parse.js';
import type { MetricSample } from './gui-monitor-parse.js';

export type MonitorHoverHost = {
  metricHistory: MetricSample[];
  kernelEvents: CorrelationEvent[];
  correlationTip: string | null;
};

export function onCardHover(host: MonitorHoverHost, event: Event): void {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest('[data-field]');
    if (!card) return;
    const field = card instanceof HTMLElement ? asFieldId(card.dataset.field) : null;
    if (!field) return;
    let point = host.metricHistory.at(-1);
    for (let index = host.metricHistory.length - 1; index >= 0; index -= 1) {
      if (host.metricHistory[index]?.field === field) {
        point = host.metricHistory[index];
        break;
      }
    }
    if (!point) return;
    const correlation = correlateAtPoint({
      timestamp: point.timestamp,
      metricKey: point.metricKey,
      metricValue: point.value,
      events: host.kernelEvents,
      series: host.metricHistory.filter(p => p.metricKey === point.metricKey).map(p => ({
        timestamp: p.timestamp,
        value: p.value,
      })),
    });
    host.correlationTip = correlation.narrative;
    const tip = document.getElementById('monitor-content')?.querySelector('[data-correlation-tip]');
    if (tip) tip.textContent = correlation.narrative ?? '';
  }

