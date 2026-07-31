// The GUI's Correlated Event Timeline: a canvas overlay of CPU/RAM/GPU/temp
// history with kernel/system log events marked at their timestamp, plus an
// always-rendered text list of detected spikes and their nearby events so
// screen-reader/no-color users get the same information non-visually.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { warn as logWarn } from './log.js';
import { storageParse, storageSetJson } from './storage.js';
import {
  MetricHistoryBuffer,
  type MetricHistoryKey,
  type MetricPoint,
  type MetricSpike,
} from '../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../shared/monitoring/timeline-correlation.js';
import { isJsonObject } from '../shared/safe-json.js';
import { finiteNumberOrNull } from './renderer-contracts.js';

export const STORAGE_KEY = 'timelineSettings';
// GUI's stats poll is a fixed 2000ms constant (gui-renderer.js's
// STATS_POLL_INTERVAL_MS) with no per-tab speed-up, so 1s resolution isn't
// achievable without a second poll loop — see the design doc for why that
// tradeoff was made deliberately rather than added here.
export const WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000] as const;
export const RESOLUTION_OPTIONS_MS = [2000, 5000, 10000] as const;
const DEFAULT_WINDOW_MS = WINDOW_OPTIONS_MS[0];
const DEFAULT_RESOLUTION_MS = RESOLUTION_OPTIONS_MS[0];
export const TEMP_DOMAIN_MAX = 120;
export const CHART_METRICS: readonly MetricHistoryKey[] = ['cpu', 'ram', 'gpu', 'temp'];
const MAX_EVENTS = 2000;
const MAX_EVENT_MESSAGE_LENGTH = 2000;

export type TimelineWindowMs = (typeof WINDOW_OPTIONS_MS)[number];
export type TimelineResolutionMs = (typeof RESOLUTION_OPTIONS_MS)[number];
export type EventSeverity = 'critical' | 'error' | 'warning' | 'info';
type EventSource = 'journalctl' | 'dmesg';
type AvailabilityReason = 'permission-denied' | 'no-systemd' | 'unknown';

export interface TimelineSettings {
  readonly windowMs: TimelineWindowMs;
  readonly resolutionMs: TimelineResolutionMs;
}

export interface KernelEvent {
  readonly timestamp: number;
  readonly message: string;
  readonly subsystemLabel: string;
  readonly severity: EventSeverity;
  readonly source: EventSource | null;
}

export interface EventAvailability {
  readonly available: boolean;
  readonly source: EventSource | null;
  readonly reason: AvailabilityReason | null;
}

interface KernelEventsResult {
  readonly availability: EventAvailability;
  readonly events: KernelEvent[];
}

export interface TimelineViewOptions {
  readonly getKernelEvents: (windowMs: TimelineWindowMs) => Promise<unknown>;
}


function boundedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return value.slice(0, maxLength);
}

export function isWindowMs(value: unknown): value is TimelineWindowMs {
  return typeof value === 'number' && WINDOW_OPTIONS_MS.some(option => option === value);
}

export function isResolutionMs(value: unknown): value is TimelineResolutionMs {
  return typeof value === 'number' && RESOLUTION_OPTIONS_MS.some(option => option === value);
}

export function parseTimelineSettings(value: unknown): TimelineSettings {
  const saved = isJsonObject(value) ? value : {};
  return {
    windowMs: isWindowMs(saved.windowMs) ? saved.windowMs : DEFAULT_WINDOW_MS,
    resolutionMs: isResolutionMs(saved.resolutionMs) ? saved.resolutionMs : DEFAULT_RESOLUTION_MS,
  };
}

export function loadSettings(): TimelineSettings {
  return parseTimelineSettings(storageParse(STORAGE_KEY, null));
}

function parseAvailability(value: unknown): EventAvailability {
  if (!isJsonObject(value)) return { available: false, source: null, reason: 'unknown' };
  const source = value.source === 'journalctl' || value.source === 'dmesg' ? value.source : null;
  const reason = value.reason === 'permission-denied' || value.reason === 'no-systemd'
    ? value.reason
    : value.reason === null && value.available === true ? null : 'unknown';
  return { available: value.available === true, source, reason };
}

function parseKernelEvent(value: unknown): KernelEvent | null {
  if (!isJsonObject(value)) return null;
  const timestamp = finiteNumberOrNull(value.timestamp);
  const message = boundedText(value.message, MAX_EVENT_MESSAGE_LENGTH);
  const subsystemLabel = boundedText(value.subsystemLabel, 120);
  if (timestamp === null || timestamp <= 0 || !message || !subsystemLabel) return null;
  const severity: EventSeverity = value.severity === 'critical' || value.severity === 'error'
    || value.severity === 'warning' ? value.severity : 'info';
  const source = value.source === 'journalctl' || value.source === 'dmesg' ? value.source : null;
  return { timestamp, message, subsystemLabel, severity, source };
}

export function parseKernelEventsResult(value: unknown): KernelEventsResult {
  if (!isJsonObject(value)) {
    return { availability: { available: false, source: null, reason: 'unknown' }, events: [] };
  }
  const events = Array.isArray(value.events)
    ? value.events.slice(-MAX_EVENTS).flatMap((candidate) => {
      const event = parseKernelEvent(candidate);
      return event ? [event] : [];
    })
    : [];
  return { availability: parseAvailability(value.availability), events };
}

export function readColor(variableName: string, fallback: string): string {
  const value = getComputedStyle(document.body).getPropertyValue(variableName).trim();
  return value || fallback;
}

