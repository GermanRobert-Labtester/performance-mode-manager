// Pure CPU/thermal parsing, throttle detection, governor/EPP recommendations.

export const THROTTLE_FREQ_RATIO = 0.85;
export const THROTTLE_CPU_LOAD_MIN = 45;
export const THERMAL_HEADROOM_WARN_C = 15;
export const THERMAL_HEADROOM_CRITICAL_C = 5;
export const MAX_THERMAL_HISTORY = 120;

export interface EppPreset {
  readonly value: string;
  readonly label: string;
  readonly scenario: string;
}

function eppPreset(value: string, label: string, scenario: string): EppPreset {
  return Object.freeze({ value, label, scenario });
}

export const EPP_PRESETS: Readonly<Record<string, EppPreset>> = Object.freeze({
  maxBattery: eppPreset('power', 'Max battery life', 'on battery, light desktop use'),
  balanced: eppPreset('balance_performance', 'Balanced', 'AC power, everyday use'),
  responsive: eppPreset('balance_performance', 'Responsive desktop', 'UI latency sensitive workloads'),
  maxPerformance: eppPreset('performance', 'Max performance', 'gaming, compilation, heavy compute'),
  lowLatencyAudio: eppPreset('performance', 'Low-latency audio', 'prevent xruns — higher minimum frequency'),
});

export const GOVERNOR_CONTEXT_MAP: Readonly<Record<string, string>> = Object.freeze({
  'power-saver': 'powersave',
  'extreme-power': 'powersave',
  balanced: 'schedutil',
  performance: 'performance',
  'extreme-performance': 'performance',
});

interface UnknownRecord {
  readonly [key: string]: unknown;
}

export interface ThermalZone {
  readonly id: string | null;
  readonly type: string;
  readonly tempC: number;
  readonly tripC: number | null;
}

export interface SensorReading {
  readonly chip: string | null;
  readonly label: string;
  readonly tempC: number;
}

export interface ThermalSample {
  readonly timestamp: number;
  readonly tempC: number | null;
  readonly cpuPercent?: number;
  readonly freqMhz?: number | null;
  readonly throttling?: boolean;
  readonly throttleReason?: string | null;
}

export interface ThrottleResult {
  readonly throttling: boolean;
  readonly reason: 'cpu-frequency-capped-under-load' | 'thermal-pressure' | null;
  readonly freqRatio: number | null;
  readonly detail?: string;
}

export type ThermalHeadroomLevel = 'unknown' | 'ok' | 'warning' | 'critical';

export type ThermalHeadroom =
  | { readonly headroomC: null; readonly level: 'unknown' }
  | {
      readonly headroomC: number;
      readonly level: Exclude<ThermalHeadroomLevel, 'unknown'>;
      readonly tripC: number;
      readonly tempC: number;
    };

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function boundedCount(value: unknown, fallback: number): number {
  const number = finiteNumber(value);
  if (number == null) return fallback;
  return Math.min(10_000, Math.max(1, Math.floor(number)));
}

function normalizeThermalSample(value: unknown): ThermalSample | null {
  if (!isRecord(value)) return null;
  const timestamp = finiteNumber(value.timestamp);
  if (timestamp == null) return null;
  const tempC = finiteNumber(value.tempC);
  const cpuPercent = finiteNumber(value.cpuPercent);
  const freqMhz = finiteNumber(value.freqMhz);
  const throttleReason = typeof value.throttleReason === 'string' ? value.throttleReason : null;
  return {
    timestamp,
    tempC,
    ...(cpuPercent == null ? {} : { cpuPercent }),
    ...(freqMhz == null ? {} : { freqMhz }),
    ...(typeof value.throttling === 'boolean' ? { throttling: value.throttling } : {}),
    ...(throttleReason == null ? {} : { throttleReason }),
  };
}

export function normalizeThermalHistory(history: unknown): ThermalSample[] {
  if (!Array.isArray(history)) return [];
  const samples: ThermalSample[] = [];
  for (const value of history) {
    const sample = normalizeThermalSample(value);
    if (sample) samples.push(sample);
  }
  return samples;
}

export function celsiusFromMilliC(value: unknown): number | null {
  const milli = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(milli) || milli <= 0) return null;
  return milli / 1000;
}

export function parseThermalZones(entries: unknown): ThermalZone[] {
  if (!Array.isArray(entries)) return [];
  const zones: ThermalZone[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const tempC = celsiusFromMilliC(entry.tempMilliC);
    if (tempC == null) continue;
    zones.push({
      id: typeof entry.id === 'string' ? entry.id : null,
      type: typeof entry.type === 'string' ? entry.type : 'unknown',
      tempC,
      tripC: celsiusFromMilliC(entry.tripMilliC),
    });
  }
  return zones;
}

export function pickPrimaryTempC(zones: readonly ThermalZone[] | null | undefined): number | null {
  if (!zones || zones.length === 0) return null;
  const preferred = zones.find(zone => /pkg|cpu|tctl|k10temp/i.test(zone.type));
  if (preferred) return preferred.tempC;
  let maximum: number | null = null;
  for (const zone of zones) {
    if (maximum == null || zone.tempC > maximum) maximum = zone.tempC;
  }
  return maximum;
}

export function parseSensorsText(text: unknown): SensorReading[] {
  const readings: SensorReading[] = [];
  let currentChip: string | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const chipMatch = /^([\w-]+)-pci-/.exec(line.trim());
    const chipName = chipMatch?.[1];
    if (chipName) {
      currentChip = chipName;
      continue;
    }
    const reading = /^(.+?):\s+\+?([\d.]+)\s*°C/.exec(line.trim());
    const label = reading?.[1];
    const rawTemp = reading?.[2];
    if (!label || !rawTemp) continue;
    const tempC = Number.parseFloat(rawTemp);
    if (!Number.isFinite(tempC)) continue;
    readings.push({ chip: currentChip, label: label.trim(), tempC });
  }
  return readings;
}


export {
  detectFrequencyThrottle,
  buildThermalHeadroom,
  appendThermalSample,
  correlateThrottleEvents,
  type ThrottleEvent,
} from './cpu-thermal-throttle.js';

export {
  recommendGovernor,
  recommendEpp,
  parseEppState,
  buildThermalSparkline,
} from './cpu-thermal-recommendations.js';
