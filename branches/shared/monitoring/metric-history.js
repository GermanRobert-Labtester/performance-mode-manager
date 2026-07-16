import { THERMAL_WARNING_C } from '../diagnosis/rules/thermal.js';

const METRIC_KEYS = ['cpu', 'ram', 'gpu', 'temp', 'power'];
const PERCENT_DELTA_THRESHOLD = 30;
const PERCENT_ABSOLUTE_THRESHOLD = 90;

function isPercentSpike(previous, current) {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return false;
  if (current - previous >= PERCENT_DELTA_THRESHOLD) return true;
  return current >= PERCENT_ABSOLUTE_THRESHOLD && previous < PERCENT_ABSOLUTE_THRESHOLD;
}

const SPIKE_RULES = {
  cpu: isPercentSpike,
  gpu: isPercentSpike,
  ram: isPercentSpike,
  temp: (previous, current) =>
    Number.isFinite(previous) && Number.isFinite(current)
      && current >= THERMAL_WARNING_C && previous < THERMAL_WARNING_C,
  power: () => false,
};

export class MetricHistoryBuffer {
  constructor({ windowMs, resolutionMs }) {
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.series = Object.fromEntries(METRIC_KEYS.map(key => [key, []]));
    this.lastRecordedAt = 0;
  }

  setWindow({ windowMs, resolutionMs }) {
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.trim();
  }

  recordSample(stats) {
    if (!stats || typeof stats !== 'object') return;
    const timestamp = Number.isFinite(stats.timestamp) ? stats.timestamp : Date.now();
    if (timestamp - this.lastRecordedAt < this.resolutionMs) return;
    this.lastRecordedAt = timestamp;
    for (const key of METRIC_KEYS) {
      const value = stats[key];
      if (!Number.isFinite(value)) continue;
      this.series[key].push({ timestamp, value });
    }
    this.trim();
  }

  trim() {
    const cutoff = this.lastRecordedAt - this.windowMs;
    const maxSamples = Math.max(1, Math.ceil(this.windowMs / this.resolutionMs));
    for (const key of METRIC_KEYS) {
      let points = this.series[key].filter(point => point.timestamp >= cutoff);
      if (points.length > maxSamples) points = points.slice(points.length - maxSamples);
      this.series[key] = points;
    }
  }

  getSeries(metricKey) {
    return this.series[metricKey] ? [...this.series[metricKey]] : [];
  }

  detectSpikes(metricKey) {
    const rule = SPIKE_RULES[metricKey];
    const points = this.series[metricKey] ?? [];
    if (!rule || points.length < 2) return [];
    const spikes = [];
    for (let i = 1; i < points.length; i++) {
      if (rule(points[i - 1].value, points[i].value)) {
        spikes.push({
          metric: metricKey,
          timestamp: points[i].timestamp,
          value: points[i].value,
          delta: points[i].value - points[i - 1].value,
        });
      }
    }
    return spikes;
  }
}

export const METRIC_HISTORY_KEYS = METRIC_KEYS;