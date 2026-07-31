import { THERMAL_WARNING_C } from '../diagnosis/rules/thermal.js';

export type MetricHistoryKey = 'cpu' | 'ram' | 'gpu' | 'temp' | 'power';

export interface MetricPoint {
  readonly timestamp: number;
  readonly value: number;
}

export interface MetricSpike extends MetricPoint {
  readonly metric: MetricHistoryKey;
  readonly delta: number;
}

export interface MetricHistoryOptions {
  readonly windowMs: number;
  readonly resolutionMs: number;
}

const METRIC_KEYS: readonly MetricHistoryKey[] = ['cpu', 'ram', 'gpu', 'temp', 'power'];
const PERCENT_DELTA_THRESHOLD = 30;
const PERCENT_ABSOLUTE_THRESHOLD = 90;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isPercentSpike(previous: number, current: number): boolean {
  if (current - previous >= PERCENT_DELTA_THRESHOLD) return true;
  return current >= PERCENT_ABSOLUTE_THRESHOLD && previous < PERCENT_ABSOLUTE_THRESHOLD;
}

const SPIKE_RULES: Readonly<Record<MetricHistoryKey, (previous: number, current: number) => boolean>> = {
  cpu: isPercentSpike,
  gpu: isPercentSpike,
  ram: isPercentSpike,
  temp: (previous, current) => current >= THERMAL_WARNING_C && previous < THERMAL_WARNING_C,
  power: () => false,
};

function normalizeWindow(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export class MetricHistoryBuffer {
  windowMs: number;
  resolutionMs: number;
  readonly series: Record<MetricHistoryKey, MetricPoint[]>;
  lastRecordedAt: number;

  constructor({ windowMs, resolutionMs }: MetricHistoryOptions) {
    this.windowMs = normalizeWindow(windowMs, 5 * 60 * 1000);
    this.resolutionMs = normalizeWindow(resolutionMs, 2000);
    this.series = { cpu: [], ram: [], gpu: [], temp: [], power: [] };
    this.lastRecordedAt = 0;
  }

  setWindow({ windowMs, resolutionMs }: MetricHistoryOptions): void {
    this.windowMs = normalizeWindow(windowMs, this.windowMs);
    this.resolutionMs = normalizeWindow(resolutionMs, this.resolutionMs);
    this.trim();
  }

  recordSample(stats: unknown): void {
    if (!isRecord(stats)) return;
    const sampleTimestamp = finiteNumber(stats.timestamp);
    const timestamp = sampleTimestamp ?? Date.now();
    if (timestamp - this.lastRecordedAt < this.resolutionMs) return;
    this.lastRecordedAt = timestamp;
    for (const key of METRIC_KEYS) {
      const value = finiteNumber(stats[key]);
      if (value === null) continue;
      this.series[key].push({ timestamp, value });
    }
    this.trim();
  }

  trim(): void {
    const cutoff = this.lastRecordedAt - this.windowMs;
    const maxSamples = Math.max(1, Math.ceil(this.windowMs / this.resolutionMs));
    for (const key of METRIC_KEYS) {
      let points = this.series[key].filter(point => point.timestamp >= cutoff);
      if (points.length > maxSamples) points = points.slice(points.length - maxSamples);
      this.series[key] = points;
    }
  }

  getSeries(metricKey: MetricHistoryKey): MetricPoint[] {
    return [...this.series[metricKey]];
  }

  detectSpikes(metricKey: MetricHistoryKey): MetricSpike[] {
    const rule = SPIKE_RULES[metricKey];
    const points = this.series[metricKey];
    if (points.length < 2) return [];
    const spikes: MetricSpike[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const current = points[index];
      if (!previous || !current || !rule(previous.value, current.value)) continue;
      spikes.push({
        metric: metricKey,
        timestamp: current.timestamp,
        value: current.value,
        delta: current.value - previous.value,
      });
    }
    return spikes;
  }
}

export const METRIC_HISTORY_KEYS = METRIC_KEYS;
