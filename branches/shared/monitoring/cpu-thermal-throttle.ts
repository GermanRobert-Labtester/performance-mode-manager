// Frequency throttle detection and thermal headroom.
import {
  THROTTLE_CPU_LOAD_MIN,
  THROTTLE_FREQ_RATIO,
  THERMAL_HEADROOM_CRITICAL_C,
  THERMAL_HEADROOM_WARN_C,
  MAX_THERMAL_HISTORY,
  normalizeThermalHistory,
  type ThrottleResult,
  type ThermalHeadroom,
  type ThermalHeadroomLevel,
  type ThermalSample,
} from './cpu-thermal-intelligence.js';

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
function boundedCount(value: unknown, fallback: number): number {
  const number = finiteNumber(value);
  if (number == null) return fallback;
  return Math.min(10_000, Math.max(1, Math.floor(number)));
}
export function detectFrequencyThrottle({
  curFreqKhz,
  maxFreqKhz,
  cpuPercent = 0,
  tempC = null,
  tripC = null,
}: {
  readonly curFreqKhz?: unknown;
  readonly maxFreqKhz?: unknown;
  readonly cpuPercent?: unknown;
  readonly tempC?: unknown;
  readonly tripC?: unknown;
}): ThrottleResult {
  const cur = finiteNumber(curFreqKhz);
  const max = finiteNumber(maxFreqKhz);
  const load = finiteNumber(cpuPercent) ?? 0;
  const temperature = finiteNumber(tempC);
  const trip = finiteNumber(tripC);
  if (cur == null || max == null || max <= 0) {
    return { throttling: false, reason: null, freqRatio: null };
  }
  const freqRatio = cur / max;
  const thermalPressure = temperature != null && trip != null && trip > 0
    ? temperature / trip
    : null;
  if (load >= THROTTLE_CPU_LOAD_MIN && freqRatio < THROTTLE_FREQ_RATIO) {
    return {
      throttling: true,
      reason: 'cpu-frequency-capped-under-load',
      freqRatio,
      detail: `CPU is at ${Math.round(freqRatio * 100)}% of max frequency while load is ${load.toFixed(0)}%.`,
    };
  }
  if (thermalPressure != null && thermalPressure >= 0.92) {
    return {
      throttling: true,
      reason: 'thermal-pressure',
      freqRatio,
      detail: `Temperature ${temperature?.toFixed(1)}°C is near the ${trip?.toFixed(1)}°C trip point.`,
    };
  }
  return { throttling: false, reason: null, freqRatio };
}

export function buildThermalHeadroom({ tempC, tripC }: {
  readonly tempC?: unknown;
  readonly tripC?: unknown;
}): ThermalHeadroom {
  const temperature = finiteNumber(tempC);
  const trip = finiteNumber(tripC);
  if (temperature == null || trip == null || trip <= 0) {
    return { headroomC: null, level: 'unknown' };
  }
  const headroomC = trip - temperature;
  let level: Exclude<ThermalHeadroomLevel, 'unknown'> = 'ok';
  if (headroomC <= THERMAL_HEADROOM_CRITICAL_C) level = 'critical';
  else if (headroomC <= THERMAL_HEADROOM_WARN_C) level = 'warning';
  return { headroomC, level, tripC: trip, tempC: temperature };
}

export function appendThermalSample(
  history: unknown,
  sample: ThermalSample,
  maxEntries: number = MAX_THERMAL_HISTORY,
): ThermalSample[] {
  const list = normalizeThermalHistory(history);
  list.push(sample);
  return list.slice(-boundedCount(maxEntries, MAX_THERMAL_HISTORY));
}

export interface ThrottleEvent {
  readonly at: number;
  readonly tempC: number | null;
  readonly cpuPercent?: number;
  readonly freqMhz?: number | null;
  readonly reason?: string | null;
}

export function correlateThrottleEvents(history: unknown, windowMs: number = 300_000): {
  readonly events: ThrottleEvent[];
  readonly spikeCorrelations: ThrottleEvent[];
} {
  const samples = normalizeThermalHistory(history);
  if (samples.length < 2) return { events: [], spikeCorrelations: [] };
  const events: ThrottleEvent[] = [];
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    if (!previous || !current || previous.throttling || !current.throttling) continue;
    events.push({
      at: current.timestamp,
      tempC: current.tempC,
      ...(current.cpuPercent == null ? {} : { cpuPercent: current.cpuPercent }),
      ...(current.freqMhz == null ? {} : { freqMhz: current.freqMhz }),
      ...(current.throttleReason == null ? {} : { reason: current.throttleReason }),
    });
  }
  const safeWindowMs = Math.max(0, finiteNumber(windowMs) ?? 300_000);
  const cutoff = Date.now() - safeWindowMs;
  const recent = samples.filter(row => row.timestamp >= cutoff);
  const spikeCorrelations = events.filter(event => {
    const near = recent.find(row => Math.abs(row.timestamp - event.at) <= 5000);
    return (near?.cpuPercent ?? 0) >= THROTTLE_CPU_LOAD_MIN;
  });
  return { events: events.slice(-20), spikeCorrelations };
}


