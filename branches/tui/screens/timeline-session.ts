// Timeline session: fetch/draw/input helpers.
import monitor from '../../shared/monitoring/monitor-service.js';
import { kernelEvents } from '../../shared/monitoring/kernel-events-service.js';
import {
  MetricHistoryBuffer,
  type MetricHistoryKey,
} from '../../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../../shared/monitoring/timeline-correlation.js';
import type { KernelEvent } from '../../shared/monitoring/kernel-log-parser.js';
import type { KeyEvent } from '../monitor-input.js';
import {
  renderMetricRow,
  renderCorrelatedList,
  renderAvailabilityNotice,
  type ThemeTokens,
} from '../monitor-timeline.js';

export const TIMELINE_WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000] as const;
export const TIMELINE_RESOLUTION_OPTIONS_MS = [1000, 2000, 5000, 10000] as const;
export const TIMELINE_METRICS: readonly MetricHistoryKey[] = ['cpu', 'ram', 'gpu', 'temp'];

export function nextIn<T>(list: readonly T[], current: T): T {
  const idx = list.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;
  return list[(safeIdx + 1) % list.length] as T;
}

export type TimelineHost = {
  theme: ThemeTokens & { bold?: string; dim?: string; reset?: string };
  timelineWindowMs?: number;
  timelineResolutionMs?: number;
  screenReaderMode?: boolean;
  hasShutDown?: boolean;
  clear(): void;
  printHeader(): void;
  saveConfig?(): Promise<void>;
};

export type TimelineState = {
  history: MetricHistoryBuffer;
  events: KernelEvent[];
  availability: {
    available: boolean;
    source: KernelEvent['source'] | null;
    reason: string | null;
  };
};

export function createTimelineState(host: TimelineHost): TimelineState {
  return {
    history: new MetricHistoryBuffer({
      windowMs: host.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0],
      resolutionMs: host.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0],
    }),
    events: [],
    availability: { available: true, source: null, reason: null },
  };
}

export async function fetchTimeline(host: TimelineHost, state: TimelineState): Promise<void> {
  try {
    state.history.recordSample(await monitor.getSystemStats());
  } catch {
    // keep last sample
  }
  try {
    await kernelEvents.refresh();
    state.availability = kernelEvents.getAvailability();
    state.events = kernelEvents.getRecentEvents({ windowMs: host.timelineWindowMs });
  } catch {
    state.availability = { available: false, source: null, reason: 'unknown' };
  }
}

export function drawTimeline(host: TimelineHost, state: TimelineState): void {
  host.clear();
  host.printHeader();
  const { bold = '', dim = '', reset = '' } = host.theme;

  console.log(`${bold}📈 Correlated Event Timeline${reset}`);
  console.log(
    `${dim}Window: ${(host.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0]) / 60000}min · Resolution: ${(host.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0]) / 1000}s${reset}\n`,
  );

  const notice = renderAvailabilityNotice(state.availability);
  if (notice) console.log(`${dim}${notice}${reset}\n`);

  if (!host.screenReaderMode) {
    for (const metric of TIMELINE_METRICS) {
      console.log(renderMetricRow(metric, state.history.getSeries(metric), { theme: host.theme }));
    }
    console.log('');
  }

  const spikes = TIMELINE_METRICS.flatMap(metric => state.history.detectSpikes(metric));
  const correlated = correlateSpikes(spikes, state.events);
  console.log(`${bold}Spikes & nearby events${reset}`);
  renderCorrelatedList(correlated, { theme: host.theme }).forEach(line => console.log(line));

  console.log(`\n${dim}Commands: w window · u resolution · r refresh · q/Esc back${reset}`);
}

export type TimelineInputCtx = {
  host: TimelineHost;
  state: TimelineState;
  setKeepRunning: (v: boolean) => void;
  restartTimer: (ms: number) => void;
};

export async function handleTimelineKeys(
  ctx: TimelineInputCtx,
  keys: KeyEvent[],
): Promise<void> {
  const { host, state } = ctx;
  for (const key of keys) {
    const str = key.str ?? '';
    const name = key.name;
    if (str === 'q' || name === 'escape' || (key.ctrl && name === 'ctrl-c')) {
      ctx.setKeepRunning(false);
      return;
    }
    if (str === 'r') {
      await fetchTimeline(host, state);
    } else if (str === 'w') {
      host.timelineWindowMs = nextIn(
        TIMELINE_WINDOW_OPTIONS_MS,
        host.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0],
      );
      state.history.setWindow({
        windowMs: host.timelineWindowMs,
        resolutionMs: host.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0],
      });
      await host.saveConfig?.();
    } else if (str === 'u') {
      host.timelineResolutionMs = nextIn(
        TIMELINE_RESOLUTION_OPTIONS_MS,
        host.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0],
      );
      state.history.setWindow({
        windowMs: host.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0],
        resolutionMs: host.timelineResolutionMs,
      });
      ctx.restartTimer(host.timelineResolutionMs);
      await host.saveConfig?.();
    } else {
      continue;
    }
    drawTimeline(host, state);
  }
}
