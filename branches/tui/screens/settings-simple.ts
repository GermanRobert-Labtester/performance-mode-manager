// Simple (non-async) settings choice handlers.
import {
  MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS, nextIn
} from '../../shared/monitor-config.js';
import { STYLE_IDS, getStyle } from '../../shared/monitor-styles.js';
import { PROCESS_VIEWS, nextProcessView } from '../../shared/process-views.js';
import { REFRESH_RATES_MS } from '../tui-constants.js';

export type SettingsResult =
  | { changed: boolean; message?: string; blocked?: never }
  | { blocked: string; changed?: never; message?: never }
  | null;

function toggleDensity(host): SettingsResult {
  if (host.screenReaderMode) return { blocked: 'Detailed density is required in screen reader mode.' };
  host.setDensity(host.density === 'compact' ? 'detailed' : 'compact');
  return { changed: true, message: `Density set to ${host.density}` };
}

function toggleLiveRedraw(host): SettingsResult {
  if (host.screenReaderMode) return { blocked: 'Live redraw is disabled in screen reader mode.' };
  host.liveRedraw = !host.liveRedraw;
  host.applyLiveRedrawState();
  return { changed: true, message: `Live redraw ${host.liveRedraw ? 'enabled' : 'disabled'}` };
}

function toggleScreenReader(host): SettingsResult {
  host.setScreenReaderMode(!host.screenReaderMode);
  return { changed: true, message: `Screen reader mode ${host.screenReaderMode ? 'enabled' : 'disabled'}` };
}

function cycleRefresh(host): SettingsResult {
  host.monitorRefreshRateMs = nextIn(REFRESH_RATES_MS, host.monitorRefreshRateMs);
  return { changed: true, message: `Monitor refresh every ${(host.monitorRefreshRateMs / 1000).toFixed(1)}s` };
}

function cycleStyle(host): SettingsResult {
  host.setMonitorStyle(nextIn(STYLE_IDS, host.monitorStyleId));
  return { changed: true, message: `Monitor style: ${getStyle(host.monitorStyleId).name}` };
}

function cycleLayout(host): SettingsResult {
  host.monitorLayout = nextIn(MONITOR_LAYOUT_IDS, host.monitorLayout);
  return {
    changed: true,
    message: `Monitor layout: ${MONITOR_LAYOUTS.find(l => l.id === host.monitorLayout)?.name ?? host.monitorLayout}`,
  };
}

function cycleLegend(host): SettingsResult {
  host.monitorLegend = nextIn(LEGEND_POSITIONS, host.monitorLegend);
  return { changed: true, message: `Legend position: ${host.monitorLegend}` };
}

function cycleProcessView(host): SettingsResult {
  host.processView = nextProcessView(host.processView);
  return {
    changed: true,
    message: `Process view: ${PROCESS_VIEWS.find(v => v.id === host.processView)?.label ?? host.processView}`,
  };
}

const SIMPLE_CHOICES: Record<string, (host) => SettingsResult> = {
  '2': toggleDensity,
  '3': toggleLiveRedraw,
  '4': toggleScreenReader,
  '5': cycleRefresh,
  '6': cycleStyle,
  '7': cycleLayout,
  '8': cycleLegend,
  '9': cycleProcessView,
};

export function applySimpleChoice(host, choice: string): SettingsResult {
  return SIMPLE_CHOICES[choice]?.(host) ?? null;
}
