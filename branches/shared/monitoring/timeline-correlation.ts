export const DEFAULT_CORRELATION_WINDOW_MS = 5000;

interface Timestamped {
  readonly timestamp: number;
}

export type CorrelatedSpike<Spike extends Timestamped, Event extends Timestamped> = Spike & {
  readonly relatedEvents: Event[];
};

interface CorrelationOptions {
  readonly windowMs?: number;
}

export function correlateSpikes<Spike extends Timestamped, Event extends Timestamped>(
  spikes: readonly Spike[] | null | undefined,
  events: readonly Event[] | null | undefined,
  { windowMs = DEFAULT_CORRELATION_WINDOW_MS }: CorrelationOptions = {},
): CorrelatedSpike<Spike, Event>[] {
  if (!Array.isArray(spikes)) return [];
  const safeEvents = Array.isArray(events) ? events : [];
  const boundedWindow = Number.isFinite(windowMs) && windowMs >= 0
    ? windowMs
    : DEFAULT_CORRELATION_WINDOW_MS;
  return spikes.map(spike => ({
    ...spike,
    relatedEvents: safeEvents.filter(event =>
      Number.isFinite(event.timestamp)
      && Math.abs(event.timestamp - spike.timestamp) <= boundedWindow
    ),
  }));
}
