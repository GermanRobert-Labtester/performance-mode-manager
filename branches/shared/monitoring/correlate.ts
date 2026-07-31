// Metric-point ↔ kernel/event correlation for hover tooltips and monitor overlays.

const DEFAULT_WINDOW_MS = 5_000;

export interface CorrelationEvent {
  readonly timestamp?: number;
  readonly message?: string;
  readonly summary?: string;
  readonly comm?: string;
  readonly priority?: string;
  readonly severity?: string;
  readonly valueDelta?: number;
}

export interface MetricPoint {
  readonly timestamp: number;
  readonly value: number;
}

export interface CorrelatePointInput {
  readonly timestamp: number;
  readonly metricKey?: string;
  readonly metricValue?: number;
  readonly events?: readonly CorrelationEvent[];
  readonly series?: readonly MetricPoint[];
  readonly windowMs?: number;
}

export interface CorrelationResult {
  readonly events: readonly CorrelationEvent[];
  readonly narrative: string | null;
}

function relevanceScore(event: CorrelationEvent, metricKey?: string, metricValue?: number): number {
  let score = 0;
  const text = `${event.message ?? ''} ${event.summary ?? ''} ${event.comm ?? ''}`.toLowerCase();
  if (metricKey === 'temp' && /thermal|thrott|temperature|trip/i.test(text)) score += 3;
  if (metricKey === 'cpu' && /stress|cpu|sched|freq|thrott/i.test(text)) score += 2;
  if (metricKey === 'ram' && /oom|memory|psi|rss|swap/i.test(text)) score += 3;
  if (metricKey === 'gpu' && /gpu|drm|amdgpu|nvidia/i.test(text)) score += 2;
  if (typeof event.valueDelta === 'number' && Number.isFinite(event.valueDelta)
    && typeof metricValue === 'number' && Number.isFinite(metricValue)) {
    score += Math.min(2, Math.abs(event.valueDelta) / 10);
  }
  if (event.priority === 'critical' || event.severity === 'critical') score += 2;
  if (event.priority === 'warning' || event.severity === 'warning') score += 1;
  return score;
}

export function correlateAtPoint(input: CorrelatePointInput): CorrelationResult {
  const timestamp = Number.isFinite(input.timestamp) ? input.timestamp : null;
  if (timestamp === null) return { events: [], narrative: null };
  const windowMs = typeof input.windowMs === 'number' && Number.isFinite(input.windowMs)
    ? Math.max(0, input.windowMs)
    : DEFAULT_WINDOW_MS;
  const events = Array.isArray(input.events) ? input.events : [];
  const ranked = events
    .filter((event) => typeof event.timestamp === 'number'
      && Number.isFinite(event.timestamp)
      && Math.abs(event.timestamp - timestamp) <= windowMs)
    .map((event) => ({
      event,
      score: relevanceScore(event, input.metricKey, input.metricValue),
      deltaMs: Math.abs((event.timestamp ?? timestamp) - timestamp),
    }))
    .sort((a, b) => b.score - a.score || a.deltaMs - b.deltaMs);
  const top = ranked.slice(0, 4).map((entry) => entry.event);
  return {
    events: top,
    narrative: buildNarrative({
      metricKey: input.metricKey,
      metricValue: input.metricValue,
      events: top,
      series: input.series,
      timestamp,
    }),
  };
}

function trendLabel(series: readonly MetricPoint[] | undefined): 'stable' | 'rising' | 'falling' {
  if (!Array.isArray(series) || series.length < 2) return 'stable';
  const first = series[0]?.value;
  const last = series.at(-1)?.value;
  if (typeof first !== 'number' || !Number.isFinite(first) || typeof last !== 'number' || !Number.isFinite(last)) return 'stable';
  const delta = last - first;
  if (Math.abs(delta) < 1) return 'stable';
  return delta > 0 ? 'rising' : 'falling';
}

function buildNarrative({
  metricKey,
  metricValue,
  events,
  series,
  timestamp,
}: {
  readonly metricKey?: string;
  readonly metricValue?: number;
  readonly events: readonly CorrelationEvent[];
  readonly series?: readonly MetricPoint[];
  readonly timestamp: number;
}): string | null {
  const parts: string[] = [];
  if (metricKey === 'temp' && typeof metricValue === 'number' && Number.isFinite(metricValue)) {
    parts.push(`CPU temperature: ${metricValue}°C, trend: ${trendLabel(series)}`);
  }
  for (const event of events.slice(0, 3)) {
    const label = event.summary ?? event.message ?? event.comm;
    if (label) parts.push(label);
  }
  if (parts.length === 0 && typeof metricValue === 'number' && Number.isFinite(metricValue)) {
    parts.push(`${metricKey ?? 'metric'} spike at ${new Date(timestamp).toISOString()}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

export function correlateSeriesSpikes(
  series: readonly MetricPoint[] | null | undefined,
  events: readonly CorrelationEvent[] | null | undefined,
  { windowMs = DEFAULT_WINDOW_MS, threshold }: { readonly windowMs?: number; readonly threshold?: number } = {},
): Array<{
  readonly timestamp: number;
  readonly value: number;
  readonly delta: number;
  readonly correlation: CorrelationResult;
}> {
  if (!Array.isArray(series) || series.length < 2) return [];
  const spikes = [];
  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1];
    const current = series[index];
    if (!previous || !current || !Number.isFinite(previous.value) || !Number.isFinite(current.value)) continue;
    const delta = current.value - previous.value;
    const limit = typeof threshold === 'number' && Number.isFinite(threshold) ? threshold : 10;
    if (delta >= limit || current.value >= 90) {
      spikes.push({
        timestamp: current.timestamp,
        value: current.value,
        delta,
        correlation: correlateAtPoint({
          timestamp: current.timestamp,
          metricValue: current.value,
          events: Array.isArray(events) ? events : [],
          series: series.slice(Math.max(0, index - 3), index + 1),
          windowMs,
        }),
      });
    }
  }
  return spikes;
}
