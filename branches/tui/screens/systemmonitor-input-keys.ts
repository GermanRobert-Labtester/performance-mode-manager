// Scroll + toggle key handlers for System Monitor raw-mode session.
import {
  MONITOR_FIELDS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS, SINGLE_PANEL_LAYOUTS, nextIn, prevIn
} from '../../shared/monitor-config.js';
import { STYLE_IDS } from '../../shared/monitor-styles.js';
import { nextProcessView } from '../../shared/process-views.js';
import { REFRESH_RATES_MS, PRECISION_STEPS } from '../tui-constants.js';
import type { Host } from './systemmonitor-input.js';

const SCROLL_UP = new Set(['up', 'w', 'k']);
const SCROLL_DOWN = new Set(['down', 's', 'j']);

function scrollKeyId(str: string, name: string | undefined): string {
  return name ?? str;
}

export function handleScrollKey(host: Host, str: string, name: string | undefined): boolean {
  const key = scrollKeyId(str, name);
  let delta: number | null = null;
  if (SCROLL_UP.has(key) || SCROLL_UP.has(str)) delta = -1;
  else if (SCROLL_DOWN.has(key) || SCROLL_DOWN.has(str)) delta = 1;
  else if (name === 'pageup') delta = -5;
  else if (name === 'pagedown') delta = 5;

  if (delta !== null) {
    host.monitorScrollOffset = Math.max(
      0,
      Math.min(host.monitorMaxScroll, host.monitorScrollOffset + delta),
    );
    return true;
  }
  if (name === 'left' || name === 'right') {
    if (SINGLE_PANEL_LAYOUTS.has(host.monitorLayout as 'sidebar' | 'focus')) {
      const step = name === 'right' ? 1 : -1;
      host.monitorFocusIndex = Math.max(0, host.monitorFocusIndex + step);
      host.monitorScrollOffset = 0;
    }
    return true;
  }
  return false;
}

type ToggleCtx = { startTimer: () => void };

async function saveToggle(host: Host, mutate: () => void): Promise<boolean> {
  mutate();
  await host.saveConfig();
  return true;
}

const TOGGLE_MAP: Record<string, (host: Host, ctx: ToggleCtx) => Promise<boolean>> = {
  a: async (host, ctx) => {
    host.monitorAutoRedraw = !host.monitorAutoRedraw;
    ctx.startTimer();
    await host.saveConfig();
    return true;
  },
  h: (host) => saveToggle(host, () => {
    host.monitorLegend = nextIn(LEGEND_POSITIONS, host.monitorLegend);
  }),
  b: (host) => saveToggle(host, () => { host.monitorBold = !host.monitorBold; }),
  l: (host) => saveToggle(host, () => { host.monitorUnderline = !host.monitorUnderline; }),
  c: (host) => saveToggle(host, () => { host.processView = nextProcessView(host.processView); }),
  p: (host) => saveToggle(host, () => {
    host.monitorPrecision = (host.monitorPrecision + 1) % PRECISION_STEPS;
  }),
  u: async (host, ctx) => {
    host.monitorRefreshRateMs = nextIn(REFRESH_RATES_MS, host.monitorRefreshRateMs);
    ctx.startTimer();
    await host.saveConfig();
    return true;
  },
};

async function cycleStyleOrLayout(host: Host, str: string): Promise<boolean> {
  if (str === 't' || str === 'T') {
    const step = str === 'T' ? prevIn : nextIn;
    host.setMonitorStyle(step(STYLE_IDS, host.monitorStyleId));
    await host.saveConfig();
    return true;
  }
  if (str === 'v' || str === 'V') {
    const step = str === 'V' ? prevIn : nextIn;
    host.monitorLayout = step(MONITOR_LAYOUT_IDS, host.monitorLayout);
    host.monitorScrollOffset = 0;
    await host.saveConfig();
    return true;
  }
  return false;
}

export async function handleToggleKey(
  host: Host,
  str: string,
  startTimer: () => void,
  applyFieldToggle: (id: string) => Promise<void>,
): Promise<boolean> {
  const field = MONITOR_FIELDS.find(entry => entry.key === str);
  if (field) {
    await applyFieldToggle(field.id);
    return true;
  }
  const mapped = TOGGLE_MAP[str];
  if (mapped) return mapped(host, { startTimer });
  return cycleStyleOrLayout(host, str);
}
