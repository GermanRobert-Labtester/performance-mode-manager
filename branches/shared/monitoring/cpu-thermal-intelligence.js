// Pure CPU/thermal parsing, throttle detection, governor/EPP recommendations.

export const THROTTLE_FREQ_RATIO = 0.85;
export const THROTTLE_CPU_LOAD_MIN = 45;
export const THERMAL_HEADROOM_WARN_C = 15;
export const THERMAL_HEADROOM_CRITICAL_C = 5;
export const MAX_THERMAL_HISTORY = 120;

export const EPP_PRESETS = Object.freeze({
  maxBattery: { value: 'power', label: 'Max battery life', scenario: 'on battery, light desktop use' },
  balanced: { value: 'balance_performance', label: 'Balanced', scenario: 'AC power, everyday use' },
  responsive: { value: 'balance_performance', label: 'Responsive desktop', scenario: 'UI latency sensitive workloads' },
  maxPerformance: { value: 'performance', label: 'Max performance', scenario: 'gaming, compilation, heavy compute' },
  lowLatencyAudio: { value: 'performance', label: 'Low-latency audio', scenario: 'prevent xruns — higher minimum frequency' },
});

export const GOVERNOR_CONTEXT_MAP = Object.freeze({
  'power-saver': 'powersave',
  'extreme-power': 'powersave',
  balanced: 'schedutil',
  performance: 'performance',
  'extreme-performance': 'performance',
});

export function celsiusFromMilliC(value) {
  const milli = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(milli) || milli <= 0) return null;
  return milli / 1000;
}

export function parseThermalZones(entries) {
  return (entries ?? [])
    .filter(zone => zone && typeof zone === 'object')
    .map(zone => ({
      id: zone.id ?? null,
      type: zone.type ?? 'unknown',
      tempC: celsiusFromMilliC(zone.tempMilliC),
      tripC: celsiusFromMilliC(zone.tripMilliC),
    }))
    .filter(zone => zone.tempC != null);
}

export function pickPrimaryTempC(zones) {
  if (!Array.isArray(zones) || zones.length === 0) return null;
  const preferred = zones.find(zone => /pkg|cpu|tctl|k10temp/i.test(zone.type));
  if (preferred?.tempC != null) return preferred.tempC;
  return zones.reduce((max, zone) => (
    zone.tempC != null && (max == null || zone.tempC > max) ? zone.tempC : max
  ), null);
}

export function parseSensorsText(text) {
  const readings = [];
  let currentChip = null;
  for (const line of String(text ?? '').split('\n')) {
    const chipMatch = /^([\w-]+)-pci-/.exec(line.trim());
    if (chipMatch) {
      currentChip = chipMatch[1];
      continue;
    }
    const reading = /^(.+?):\s+\+?([\d.]+)\s*°C/.exec(line.trim());
    if (!reading) continue;
    readings.push({
      chip: currentChip,
      label: reading[1].trim(),
      tempC: Number.parseFloat(reading[2]),
    });
  }
  return readings.filter(row => Number.isFinite(row.tempC));
}

export function detectFrequencyThrottle({
  curFreqKhz,
  maxFreqKhz,
  cpuPercent = 0,
  tempC = null,
  tripC = null,
}) {
  const cur = Number(curFreqKhz);
  const max = Number(maxFreqKhz);
  const load = Number(cpuPercent);
  if (!Number.isFinite(cur) || !Number.isFinite(max) || max <= 0) {
    return { throttling: false, reason: null, freqRatio: null };
  }
  const freqRatio = cur / max;
  const thermalPressure = Number.isFinite(tempC) && Number.isFinite(tripC) && tripC > 0
    ? tempC / tripC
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
      detail: `Temperature ${tempC?.toFixed?.(1)}°C is near the ${tripC?.toFixed?.(1)}°C trip point.`,
    };
  }
  return { throttling: false, reason: null, freqRatio };
}

export function buildThermalHeadroom({ tempC, tripC }) {
  if (!Number.isFinite(tempC) || !Number.isFinite(tripC) || tripC <= 0) {
    return { headroomC: null, level: 'unknown' };
  }
  const headroomC = tripC - tempC;
  let level = 'ok';
  if (headroomC <= THERMAL_HEADROOM_CRITICAL_C) level = 'critical';
  else if (headroomC <= THERMAL_HEADROOM_WARN_C) level = 'warning';
  return { headroomC, level, tripC, tempC };
}

export function appendThermalSample(history, sample, maxEntries = MAX_THERMAL_HISTORY) {
  const list = Array.isArray(history) ? [...history] : [];
  list.push(sample);
  return list.slice(-maxEntries);
}

export function correlateThrottleEvents(history, windowMs = 300_000) {
  const samples = Array.isArray(history) ? history : [];
  if (samples.length < 2) return { events: [], spikeCorrelations: [] };
  const events = [];
  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1];
    const curr = samples[i];
    if (!prev?.throttling && curr?.throttling) {
      events.push({
        at: curr.timestamp,
        tempC: curr.tempC,
        cpuPercent: curr.cpuPercent,
        freqMhz: curr.freqMhz,
        reason: curr.throttleReason,
      });
    }
  }
  const cutoff = Date.now() - windowMs;
  const recent = samples.filter(row => row.timestamp >= cutoff);
  const spikeCorrelations = events.filter(event => {
    const near = recent.find(row => Math.abs(row.timestamp - event.at) <= 5000);
    return near && near.cpuPercent >= THROTTLE_CPU_LOAD_MIN;
  });
  return { events: events.slice(-20), spikeCorrelations };
}

export function recommendGovernor({
  onAc = true,
  profileKey = 'balanced',
  tempC = null,
  headroomC = null,
  throttling = false,
  gamingHint = false,
}) {
  if (throttling || (Number.isFinite(headroomC) && headroomC <= THERMAL_HEADROOM_CRITICAL_C)) {
    return {
      governor: 'schedutil',
      reason: 'Thermals are tight — schedutil reduces burst heat better than performance.',
      freqCapMhz: Number.isFinite(tempC) && tempC > 85 ? 2800 : null,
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
}) {
  if (lowLatencyAudio) return { ...EPP_PRESETS.lowLatencyAudio, minFreqBoost: true };
  if (throttling) return { ...EPP_PRESETS.balanced, minFreqBoost: false };
  if (!onAc) return { ...EPP_PRESETS.maxBattery, minFreqBoost: false };
  if (profileKey === 'performance' || profileKey === 'extreme-performance') {
    return { ...EPP_PRESETS.maxPerformance, minFreqBoost: false };
  }
  return { ...EPP_PRESETS.balanced, minFreqBoost: false };
}

export function parseEppState({ current, available }) {
  const choices = String(available ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const value = String(current ?? '').trim() || null;
  return { current: value, available: choices, supported: choices.length > 0 };
}

export function buildThermalSparkline(history, points = 24) {
  const rows = (Array.isArray(history) ? history : []).slice(-points);
  if (rows.length === 0) return null;
  const temps = rows.map(row => row.tempC).filter(Number.isFinite);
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
      norm: Number.isFinite(row.tempC) ? (row.tempC - min) / range : 0,
      throttling: !!row.throttling,
    })),
  };
}