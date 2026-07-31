// The GUI's System Monitor: the same fields, styles, layouts and process views
// as the TUI, but expressed the way a browser wants them.
//
// The split of responsibility: JavaScript decides *which* cards exist and, for
// the single-panel layouts, which one is showing. Everything about how they look
// and arrange — columns, borders, bar glyphs, weights, the accent — is CSS,
// driven by the data-* attributes set on the monitor root. That is why adding a
// style here is a palette entry plus a CSS rule, not a new render path.

import {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND, SINGLE_PANEL_LAYOUTS,
  type MonitorFieldId, type MonitorLayoutId, type LegendPosition,
} from '../shared/monitor-config.js';
import {
  MONITOR_STYLES, STYLE_IDS, getStyle, isAccentOverridden
} from '../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW, type ProcessViewId } from '../shared/process-views.js';
import { isJsonObject } from '../shared/safe-json.js';
import { storageParse } from './storage.js';

export {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND, SINGLE_PANEL_LAYOUTS,
} from '../shared/monitor-config.js';
export type { MonitorFieldId, MonitorLayoutId, LegendPosition } from '../shared/monitor-config.js';
export {
  MONITOR_STYLES, STYLE_IDS, getStyle, isAccentOverridden,
} from '../shared/monitor-styles.js';
export {
  renderProcessPanel, renderProcessModes, renderProcessListOnly, syncProcessModeButtons,
} from './gui-processes.js';

export const STORAGE_KEY = 'monitorSettings';
const LEGACY_FIELDS_KEY = 'monitorFields';

type MonitorFields = { [Field in MonitorFieldId]: boolean };

export interface MonitorSettings {
  fields: MonitorFields;
  style: string;
  layout: MonitorLayoutId;
  legend: LegendPosition;
  bold: boolean;
  underline: boolean;
  processView: ProcessViewId;
  focusIndex: number;
}

interface MonitorProcess {
  readonly pid: number;
  readonly name: string;
  readonly user: string;
  readonly rss: number;
  readonly cpu: number;
  readonly nice: number;
  readonly realtime: boolean;
  readonly killable: boolean;
}

export interface MonitorStats {
  readonly cpu: number;
  readonly ram: number;
  readonly perCoreCpu: readonly number[];
  readonly disk: { readonly usedPercent: number; readonly total: number; readonly used: number } | null;
  readonly network: { readonly rxBytesPerSec: number; readonly txBytesPerSec: number };
  readonly uptime: number;
  readonly loadAvg: { readonly one: number; readonly five: number; readonly fifteen: number };
  readonly cpuDetails: {
    readonly modelName: string; readonly coreCount: number | null; readonly governor: string;
    readonly curFreqMhz: number | null; readonly minFreqMhz: number | null; readonly maxFreqMhz: number | null;
    readonly turbo: boolean | null;
  };
  readonly memDetails: {
    readonly total: number; readonly used: number; readonly available: number; readonly cached: number;
    readonly buffers: number; readonly swapTotal: number; readonly swapUsed: number;
  } | null;
  readonly allDisks: readonly {
    readonly target: string; readonly usedPercent: number; readonly usedBytes: number; readonly sizeBytes: number;
  }[];
  readonly battery: {
    readonly status: string; readonly capacity: number | null; readonly timeRemainingMin: number | null;
    readonly powerNowW: number | null;
  } | null;
  readonly topProcesses: readonly MonitorProcess[];
  readonly sysInfo: { readonly distro: string; readonly kernel: string; readonly arch: string; readonly hostname: string };
}

export interface MonitorCard {
  readonly id: MonitorFieldId;
  readonly short: string;
  readonly title: string;
  readonly html: string;
  readonly summary: string;
}

export interface MetricSample {
  readonly field: 'perCoreCpu' | 'memDetails';
  readonly metricKey: 'cpu' | 'ram';
  readonly value: number;
  readonly timestamp: number;
}

export interface MonitorViewOptions {
  readonly getStats: () => Promise<unknown>;
  readonly getKernelEvents?: (windowMs: number) => Promise<unknown>;
  readonly onKill?: (pid: number) => void | Promise<void>;
  readonly onProcessViewChange?: (viewId: ProcessViewId) => void;
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function asFieldId(value: unknown): MonitorFieldId | null {
  return typeof value === 'string' ? MONITOR_FIELD_IDS.find((id) => id === value) ?? null : null;
}

export function asLayoutId(value: unknown): MonitorLayoutId | null {
  return typeof value === 'string' ? MONITOR_LAYOUT_IDS.find((id) => id === value) ?? null : null;
}

export function asLegend(value: unknown): LegendPosition | null {
  return typeof value === 'string' ? LEGEND_POSITIONS.find((id) => id === value) ?? null : null;
}

export function asProcessView(value: unknown): ProcessViewId | null {
  return typeof value === 'string' ? PROCESS_VIEW_IDS.find((id) => id === value) ?? null : null;
}

function defaultSettings(): MonitorSettings {
  return {
    fields: {
      perCoreCpu: false, disk: false, network: false, uptime: false,
      cpuDetails: false, memDetails: false, allDisks: false, battery: false,
      topProcesses: false, sysInfo: false,
    },
    style: MONITOR_STYLES[0]?.id ?? 'classic',
    layout: DEFAULT_LAYOUT,
    legend: DEFAULT_LEGEND,
    bold: true,
    underline: false,
    processView: DEFAULT_PROCESS_VIEW,
    focusIndex: 0,
  };
}

export function parseMonitorSettings(saved: unknown, legacy: unknown = null): MonitorSettings {
  const defaults = defaultSettings();
  if (isJsonObject(saved)) {
    const fields = { ...defaults.fields };
    if (isJsonObject(saved.fields)) {
      for (const id of MONITOR_FIELD_IDS) fields[id] = saved.fields[id] === true;
    }
    const focusIndex = finiteNumber(saved.focusIndex, defaults.focusIndex);
    return {
      fields,
      style: typeof saved.style === 'string' && STYLE_IDS.includes(saved.style) ? saved.style : defaults.style,
      layout: asLayoutId(saved.layout) ?? defaults.layout,
      legend: asLegend(saved.legend) ?? defaults.legend,
      bold: typeof saved.bold === 'boolean' ? saved.bold : defaults.bold,
      underline: typeof saved.underline === 'boolean' ? saved.underline : defaults.underline,
      processView: asProcessView(saved.processView) ?? defaults.processView,
      focusIndex: Math.max(0, Math.floor(focusIndex)),
    };
  }
  if (isJsonObject(legacy)) {
    const fields = { ...defaults.fields };
    for (const id of MONITOR_FIELD_IDS) fields[id] = legacy[id] === true;
    return { ...defaults, fields };
  }
  return defaults;
}

export function loadSettings(): MonitorSettings {
  return parseMonitorSettings(
    storageParse(STORAGE_KEY, null),
    storageParse(LEGACY_FIELDS_KEY, null),
  );
}

export function shouldAnimateMonitor(): boolean {
  const effects = document.body?.getAttribute('data-effects') ?? 'auto';
  if (effects === 'reduced') return false;
  if (effects === 'auto' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return false;
  return true;
}

export { parseMonitorStats, parseKernelEvents } from './gui-monitor-parse-stats.js';
export { CARDS } from './gui-monitor-cards.js';
