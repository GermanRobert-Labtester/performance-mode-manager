import type { ProcessViewId } from '../shared/process-views.js';
import { toFiniteNumber, truncate as sharedTruncate } from '../shared/format.js';

const MAX_SERVICES = 512;
const MAX_PROCESSES = 4096;
const MAX_TEXT = 4096;

// BLOAT-02: single source for numeric/string primitives used by renderer + DOM.

export type NoticeLevel = 'error' | 'info' | 'success' | 'warning';

export interface RendererService {
  readonly name: string;
  readonly description: string;
  readonly active: boolean;
  readonly safe: boolean;
}

export interface RendererProcess {
  readonly pid: number;
  readonly name: string;
  readonly user: string;
  readonly rss: number;
  readonly cpu: number;
  readonly nice: number;
  readonly realtime: boolean;
  readonly killable: boolean;
}

export interface RendererState {
  readonly customMode: boolean;
  readonly services: readonly RendererService[];
  readonly processes: readonly RendererProcess[];
  readonly serviceSearch: string;
  readonly processSearch: string;
  readonly activeProfileKey: string | null;
  readonly processView: ProcessViewId;
  readonly pendingActions: ReadonlySet<string>;
}

export interface ActionResult {
  readonly success: boolean;
  readonly error: string | null;
  readonly warnings: readonly string[];
}

export interface SystemStats {
  readonly cpu: number;
  readonly ram: number;
  readonly gpu: number;
  readonly power: number;
  readonly temp: number;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function textValue(value: unknown, maxLength = MAX_TEXT): string | null {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, Math.max(1, maxLength))
    : null;
}

/** Finite number or fallback (default 0) — for metrics display. */
export function finiteNumber(value: unknown, fallback = 0): number {
  return toFiniteNumber(value, fallback);
}

/** Finite number or null — for optional fields where missing must stay missing. */
export function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Clamp a percent-like value into [0, 100]. */
export function clamp(percent: unknown): number {
  return Math.min(100, Math.max(0, toFiniteNumber(percent, 0)));
}

/** Truncate display strings (shared with TUI via format.ts). */
export function truncate(text: unknown, max = 32): string {
  return sharedTruncate(text, max);
}

/** Narrow an array to object rows only. */
export function recordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const out: Record<string, unknown>[] = [];
  for (const candidate of value) {
    const row = asRecord(candidate);
    if (row) out.push(row);
  }
  return out;
}

export function stringList(value: unknown, limit = 100, maxLength = MAX_TEXT): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  for (const candidate of value.slice(0, Math.max(0, limit))) {
    const text = textValue(candidate, maxLength);
    if (text) output.push(text);
  }
  return output;
}

export function parseServices(value: unknown): RendererService[] {
  if (!Array.isArray(value)) return [];
  const services: RendererService[] = [];
  for (const candidate of value.slice(0, MAX_SERVICES)) {
    const row = asRecord(candidate);
    const name = textValue(row?.name, 256);
    if (!row || !name) continue;
    services.push({
      name,
      description: textValue(row.description, 2000) ?? '',
      active: row.active === true,
      safe: row.safe !== false,
    });
  }
  return services;
}

export function parseProcesses(value: unknown): RendererProcess[] {
  if (!Array.isArray(value)) return [];
  const processes: RendererProcess[] = [];
  for (const candidate of value.slice(0, MAX_PROCESSES)) {
    const row = asRecord(candidate);
    const pid = finiteNumber(row?.pid, -1);
    if (!row || !Number.isSafeInteger(pid) || pid <= 0) continue;
    const realtime = row.realtime === true;
    processes.push({
      pid,
      name: textValue(row.name, MAX_TEXT) ?? '?',
      user: textValue(row.user, 256) ?? '?',
      rss: Math.max(0, finiteNumber(row.rss)),
      cpu: Math.max(0, finiteNumber(row.cpu)),
      nice: finiteNumber(row.nice, realtime ? -21 : 0),
      realtime,
      killable: row.killable !== false,
    });
  }
  return processes;
}

export function parseActionResult(value: unknown): ActionResult {
  const record = asRecord(value);
  return {
    success: record?.success === true,
    error: textValue(record?.error, 2000),
    warnings: stringList(record?.warnings, 100, 2000),
  };
}

function boundedMetric(value: unknown, maximum: number): number {
  return Math.min(maximum, Math.max(0, finiteNumber(value)));
}

export function parseSystemStats(value: unknown): SystemStats {
  const record = asRecord(value);
  return {
    cpu: boundedMetric(record?.cpu, 100),
    ram: boundedMetric(record?.ram, 100),
    gpu: boundedMetric(record?.gpu, 100),
    power: boundedMetric(record?.power, 10_000),
    temp: boundedMetric(record?.temp, 1_000),
  };
}

