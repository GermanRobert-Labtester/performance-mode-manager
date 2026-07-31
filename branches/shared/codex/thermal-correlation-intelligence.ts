// Per-core frequency histogram + thermal event correlation engine.

import {
  estimateFanLag,
  buildThermalTimelinePoints,
  correlateThermalEventCore,
} from './thermal-correlation-helpers.js';

export const FREQ_BINS_MHZ = Object.freeze([800, 1200, 2000, 3000, 4000, 5000, 6000]);
export const THROTTLE_FREQ_DROP_PCT = 15;
export const THROTTLE_WINDOW_MS = 2000;

export interface FrequencySample {
  readonly core?: number;
  readonly mhz: number;
  readonly timestamp: number;
}

export interface FrequencyBin {
  readonly mhzMin: number;
  readonly mhzMax: number;
  readonly pct: number;
}

export interface TemperatureSample {
  readonly zone: string;
  readonly c: number;
  readonly timestamp: number;
}

export interface FanSample {
  readonly zone: string;
  readonly rpm: number;
  readonly timestamp: number;
}

export interface JournalThermalEvent {
  readonly timestamp: number;
  readonly unit: string;
  readonly message: string;
}

export interface ThermalProcessSample {
  readonly pid: number;
  readonly comm?: string;
  readonly name?: string;
  readonly cpuPct?: number;
  readonly timestamp: number;
}

export interface PsiTimelinePoint {
  readonly timestamp: number;
  readonly resource: string;
  readonly avg10: number;
}

export type ThrottleResult = {
  readonly throttled: true;
  readonly at: number;
  readonly prevMhz: number;
  readonly curMhz: number;
  readonly dropPct: number;
} | {
  readonly throttled: false;
};

export function buildFreqHistogram(
  samples: readonly (FrequencySample | number)[] = [],
  bins: readonly number[] = FREQ_BINS_MHZ,
): FrequencyBin[] {
  const histogram = bins.map((mhz, i) => ({
    mhzMin: i === 0 ? 0 : bins[i - 1],
    mhzMax: mhz,
    pct: 0,
  }));
  histogram.push({ mhzMin: bins[bins.length - 1], mhzMax: Infinity, pct: 0 });
  if (!samples.length) return histogram;

  const counts = histogram.map(() => 0);
  for (const sample of samples) {
    const mhz = typeof sample === 'number' ? sample : sample.mhz;
    if (!Number.isFinite(mhz)) continue;
    const idx = histogram.findIndex(h => mhz >= h.mhzMin && mhz < h.mhzMax);
    if (idx >= 0) counts[idx] += 1;
  }
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  return histogram.map((h, i) => ({ ...h, pct: (counts[i] / total) * 100 }));
}

export function sampleFreqSeries(samples: readonly FrequencySample[], intervalMs = 100): FrequencySample[] {
  return samples.filter((s, i, arr) => {
    if (i === 0) return true;
    return (s.timestamp ?? 0) - (arr[i - 1].timestamp ?? 0) >= intervalMs;
  });
}

export function detectThrottleFromFreqDrop(
  series: readonly FrequencySample[] = [],
  dropPct = THROTTLE_FREQ_DROP_PCT,
): ThrottleResult {
  for (let i = 1; i < series.length; i += 1) {
    const prev = series[i - 1].mhz;
    const cur = series[i].mhz;
    if (!Number.isFinite(prev) || !Number.isFinite(cur) || prev <= 0) continue;
    const drop = ((prev - cur) / prev) * 100;
    if (drop >= dropPct) {
      return {
        throttled: true,
        at: series[i].timestamp ?? Date.now(),
        prevMhz: prev,
        curMhz: cur,
        dropPct: drop,
      };
    }
  }
  return { throttled: false };
}

export function detectStuckCoreCores(histogramsByCore: Readonly<Record<string, readonly FrequencyBin[]>> = {}) {
  const stuck: Array<{ core: string; lowPct: number; reason: string }> = [];
  for (const [core, hist] of Object.entries(histogramsByCore)) {
    const lowPct = hist
      .filter(h => h.mhzMax <= 2000)
      .reduce((sum, h) => sum + (h.pct ?? 0), 0);
    if (lowPct > 80) {
      stuck.push({ core, lowPct, reason: 'Core spends >80% time below 2 GHz' });
    }
  }
  return stuck;
}

export function parseJournalIsoTimestamps(text: unknown, referenceYear = new Date().getFullYear()): JournalThermalEvent[] {
  const events: JournalThermalEvent[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const iso = /^(\d{4}-\d{2}-\d{2}T[\d:.+-]+)\s+(\S+)\s+(\S+)(?:\[\d+\])?:\s*(.*)$/.exec(line);
    if (iso) {
      const ts = Date.parse(iso[1]);
      events.push({
        timestamp: Number.isFinite(ts) ? ts : Date.now(),
        unit: iso[3],
        message: iso[4].trim(),
      });
      continue;
    }
    const legacy = /^(\w{3}\s+\d{1,2}\s+[\d:]+)\s+\S+\s+(\S+)(?:\[\d+\])?:\s*(.*)$/.exec(line);
    if (!legacy) continue;
    const ts = Date.parse(`${referenceYear} ${legacy[1]}`);
    events.push({
      timestamp: Number.isFinite(ts) ? ts : Date.now(),
      unit: legacy[2],
      message: legacy[3].trim(),
    });
  }
  return events;
}

export function correlateFanWithTemp(
  tempSeries: readonly TemperatureSample[] = [],
  fanSeries: readonly FanSample[] = [],
) {
  if (!tempSeries.length || !fanSeries.length) return { correlated: false };
  const tempRise = (tempSeries.at(-1)?.c ?? 0) - (tempSeries[0]?.c ?? 0);
  const fanRise = (fanSeries.at(-1)?.rpm ?? 0) - (fanSeries[0]?.rpm ?? 0);
  const lagMs = estimateFanLag(tempSeries, fanSeries);
  return {
    correlated: tempRise > 3 && fanRise > 100,
    tempRise,
    fanRise,
    lagMs,
    fanSlow: tempRise > 5 && fanRise < 50,
  };
}

export function buildThermalTimeline(args: {
  readonly freqSeries?: readonly FrequencySample[];
  readonly tempSeries?: readonly TemperatureSample[];
  readonly journal?: readonly JournalThermalEvent[];
  readonly psi?: readonly PsiTimelinePoint[];
} = {}) {
  return buildThermalTimelinePoints(args);
}

export function correlateThermalEvent({
  throttleAt,
  processes = [],
  journal = [],
  psiMemory = null,
  fanRpmBefore = null,
  fanRpmAfter = null,
  tempBefore = null,
  tempAfter = null,
  gpuProcess = null,
  windowMs = THROTTLE_WINDOW_MS,
}: {
  readonly throttleAt: number;
  readonly processes?: readonly ThermalProcessSample[];
  readonly journal?: readonly JournalThermalEvent[];
  readonly psiMemory?: number | null;
  readonly fanRpmBefore?: number | null;
  readonly fanRpmAfter?: number | null;
  readonly tempBefore?: number | null;
  readonly tempAfter?: number | null;
  readonly gpuProcess?: ThermalProcessSample | null;
  readonly windowMs?: number;
}) {
  return correlateThermalEventCore({
    throttleAt,
    processes,
    journal,
    psiMemory,
    fanRpmBefore,
    fanRpmAfter,
    tempBefore,
    tempAfter,
    gpuProcess,
    windowMs,
  });
}
