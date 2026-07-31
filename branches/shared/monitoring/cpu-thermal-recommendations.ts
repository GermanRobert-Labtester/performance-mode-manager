// Governor/EPP recommendations and thermal sparklines.
import {
  THERMAL_HEADROOM_CRITICAL_C,
  GOVERNOR_CONTEXT_MAP,
  EPP_PRESETS,
  normalizeThermalHistory,
  type EppPreset,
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
export function recommendGovernor({
  onAc = true,
  profileKey = 'balanced',
  tempC = null,
  headroomC = null,
  throttling = false,
  gamingHint = false,
}: {
  readonly onAc?: boolean;
  readonly profileKey?: string;
  readonly tempC?: number | null;
  readonly headroomC?: number | null;
  readonly throttling?: boolean;
  readonly gamingHint?: boolean;
}): { readonly governor: string; readonly reason: string; readonly freqCapMhz: number | null } {
  if (throttling || (headroomC != null && Number.isFinite(headroomC) && headroomC <= THERMAL_HEADROOM_CRITICAL_C)) {
    return {
      governor: 'schedutil',
      reason: 'Thermals are tight — schedutil reduces burst heat better than performance.',
      freqCapMhz: tempC != null && Number.isFinite(tempC) && tempC > 85 ? 2800 : null,
    };
  }
  if (!onAc) {
    return {
      governor: 'powersave',
      reason: 'On battery — powersave extends runtime.',
      freqCapMhz: null,
    };
  }
  if (gamingHint || profileKey === 'performance' || profileKey === 'extreme-performance') {
    return {
      governor: 'performance',
      reason: 'Performance profile or gaming workload detected on AC power.',
      freqCapMhz: null,
    };
  }
  const mapped = GOVERNOR_CONTEXT_MAP[profileKey] ?? 'schedutil';
  return {
    governor: mapped,
    reason: `Profile "${profileKey}" maps to ${mapped} on AC power.`,
    freqCapMhz: null,
  };
}

export function recommendEpp({
  onAc = true,
  profileKey = 'balanced',
  throttling = false,
  lowLatencyAudio = false,
}: {
  readonly onAc?: boolean;
  readonly profileKey?: string;
  readonly throttling?: boolean;
  readonly lowLatencyAudio?: boolean;
}): EppPreset & { readonly minFreqBoost: boolean } {
  if (lowLatencyAudio) return { ...EPP_PRESETS.lowLatencyAudio, minFreqBoost: true };
  if (throttling) return { ...EPP_PRESETS.balanced, minFreqBoost: false };
  if (!onAc) return { ...EPP_PRESETS.maxBattery, minFreqBoost: false };
  if (profileKey === 'performance' || profileKey === 'extreme-performance') {
    return { ...EPP_PRESETS.maxPerformance, minFreqBoost: false };
  }
  return { ...EPP_PRESETS.balanced, minFreqBoost: false };
}

export function parseEppState({ current, available }: {
  readonly current?: unknown;
  readonly available?: unknown;
}): { readonly current: string | null; readonly available: string[]; readonly supported: boolean } {
  const choices = String(available ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const value = String(current ?? '').trim() || null;
  return { current: value, available: choices, supported: choices.length > 0 };
}

export function buildThermalSparkline(history: unknown, points: number = 24): {
  readonly min: number;
  readonly max: number;
  readonly points: ReadonlyArray<{
    readonly t: number;
    readonly tempC: number | null;
    readonly norm: number;
    readonly throttling: boolean;
  }>;
} | null {
  const rows = normalizeThermalHistory(history).slice(-boundedCount(points, 24));
  if (rows.length === 0) return null;
  const temps: number[] = [];
  for (const row of rows) {
    if (row.tempC != null) temps.push(row.tempC);
  }
  if (temps.length === 0) return null;
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const range = Math.max(max - min, 1);
  return {
    min,
    max,
    points: rows.map(row => ({
      t: row.timestamp,
      tempC: row.tempC,
      norm: row.tempC == null ? 0 : (row.tempC - min) / range,
      throttling: row.throttling === true,
    })),
  };
}
