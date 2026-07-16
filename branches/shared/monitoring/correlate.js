// Metric-point ↔ kernel/event correlation for hover tooltips and monitor overlays.

const DEFAULT_WINDOW_MS = 5000;

function relevanceScore(event, metricKey, metricValue) {
  let score = 0;
  const text = `${event?.message ?? ''} ${event?.summary ?? ''} ${event?.comm ?? ''}`.toLowerCase();
  if (metricKey === 'temp' && /thermal|thrott|temperature|trip/i.test(text)) score += 3;
  if (metricKey === 'cpu' && /stress|cpu|sched|freq|thrott/i.test(text)) score += 2;
  if (metricKey === 'ram' && /oom|memory|psi|rss|swap/i.test(text)) score += 3;
  if (metricKey === 'gpu' && /gpu|drm|amdgpu|nvidia/i.test(text)) score += 2;
  if (Number.isFinite(event?.valueDelta) && Number.isFinite(metricValue)) {
    score += Math.min(2, Math.abs(event.valueDelta) / 10);
  }
  if (event?.priority === 'critical' || event?.severity === 'critical') score += 2;
  if (event?.priority === 'warning' || event?.severity === 'warning') score += 1;
  return score;
}

/**
 * @param {{
 *   timestamp: number,
 *   metricKey?: string,
 *   metricValue?: number,
 *   events?: Array<{ timestamp?: number, message?: string, summary?: string, comm?: string, priority?: string, severity?: string, valueDelta?: number }>,
 *   series?: Array<{ timestamp: number, value: number }>,
 *   windowMs?: number,
 * }} input
 */
export function correlateAtPoint(input = {}) {
  const timestamp = Number.isFinite(input.timestamp) ? input.timestamp : null;
  if (timestamp == null) return { events: [], narrative: null };
  const windowMs = Number.isFinite(input.windowMs) ? input.windowMs : DEFAULT_WINDOW_MS;
  const events = Array.isArray(input.events) ? input.events : [];
  const inWindow = events.filter(event =>
    Number.isFinite(event?.timestamp) && Math.abs(event.timestamp - timestamp) <= windowMs
  );
  const ranked = inWindow
    .map(event => ({
      event,
      score: relevanceScore(event, input.metricKey, input.metricValue),
      deltaMs: Math.abs((event.timestamp ?? timestamp) - timestamp),
    }))
    .sort((a, b) => b.score - a.score || a.deltaMs - b.deltaMs);

  const top = ranked.slice(0, 4).map(entry => entry.event);
  const narrative = buildNarrative({
    metricKey: input.metricKey,
    metricValue: input.metricValue,
    events: top,
    series: input.series,
    timestamp,
  });
  return { events: top, narrative };
}

function trendLabel(series) {
  if (!Array.isArray(series) || series.length < 2) return 'stable';
  const first = series[0]?.value;
  const last = series.at(-1)?.value;
  if (!Number.isFinite(first) || !Number.isFinite(last)) return 'stable';
  const delta = last - first;
  if (Math.abs(delta) < 1) return 'stable';
  return delta > 0 ? 'rising' : 'falling';
}

function buildNarrative({ metricKey, metricValue, events, series, timestamp }) {
  const parts = [];
  if (metricKey === 'temp' && Number.isFinite(metricValue)) {
    parts.push(`CPU temperature: ${metricValue}°C, trend: ${trendLabel(series)}`);
  }
  for (const event of events.slice(0, 3)) {
    const label = event.summary ?? event.message ?? event.comm;
    if (label) parts.push(label);
  }
  if (parts.length === 0 && Number.isFinite(metricValue)) {
    parts.push(`${metricKey ?? 'metric'} spike at ${new Date(timestamp).toISOString()}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

export function correlateSeriesSpikes(series, events, { windowMs = DEFAULT_WINDOW_MS, threshold } = {}) {
  if (!Array.isArray(series) || series.length < 2) return [];
  const spikes = [];
  for (let i = 1; i < series.length; i += 1) {
    const prev = series[i - 1];
    const cur = series[i];
    if (!Number.isFinite(prev?.value) || !Number.isFinite(cur?.value)) continue;
    const delta = cur.value - prev.value;
    const limit = Number.isFinite(threshold) ? threshold : 10;
    if (delta >= limit || cur.value >= 90) {
      spikes.push({
        timestamp: cur.timestamp,
        value: cur.value,
        delta,
        correlation: correlateAtPoint({
          timestamp: cur.timestamp,
          metricValue: cur.value,
          events,
          series: series.slice(Math.max(0, i - 3), i + 1),
          windowMs,
        }),
      });
    }
  }
  return spikes;
}