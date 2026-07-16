export const DEFAULT_CORRELATION_WINDOW_MS = 5000;

export function correlateSpikes(spikes, events, { windowMs = DEFAULT_CORRELATION_WINDOW_MS } = {}) {
  if (!Array.isArray(spikes)) return [];
  const safeEvents = Array.isArray(events) ? events : [];
  return spikes.map(spike => ({
    ...spike,
    relatedEvents: safeEvents.filter(event =>
      Number.isFinite(event?.timestamp) && Math.abs(event.timestamp - spike.timestamp) <= windowMs
    ),
  }));
}