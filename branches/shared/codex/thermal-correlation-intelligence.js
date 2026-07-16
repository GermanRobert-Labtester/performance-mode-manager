// Per-core frequency histogram + thermal event correlation engine.

export const FREQ_BINS_MHZ = Object.freeze([800, 1200, 2000, 3000, 4000, 5000, 6000]);
export const THROTTLE_FREQ_DROP_PCT = 15;
export const THROTTLE_WINDOW_MS = 2000;

export function buildFreqHistogram(samples = [], bins = FREQ_BINS_MHZ) {
  const histogram = bins.map((mhz, i) => ({
    mhzMin: i === 0 ? 0 : bins[i - 1],
    mhzMax: mhz,
    pct: 0,
  }));
  histogram.push({ mhzMin: bins[bins.length - 1], mhzMax: Infinity, pct: 0 });
  if (!samples.length) return histogram;

  const counts = histogram.map(() => 0);
  for (const sample of samples) {
    const mhz = sample.mhz ?? sample;
    if (!Number.isFinite(mhz)) continue;
    const idx = histogram.findIndex(h => mhz >= h.mhzMin && mhz < h.mhzMax);
    if (idx >= 0) counts[idx] += 1;
  }
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  return histogram.map((h, i) => ({ ...h, pct: (counts[i] / total) * 100 }));
}

export function sampleFreqSeries(samples, intervalMs = 100) {
  return samples.filter((s, i, arr) => {
    if (i === 0) return true;
    return (s.timestamp ?? 0) - (arr[i - 1].timestamp ?? 0) >= intervalMs;
  });
}

export function detectThrottleFromFreqDrop(series = [], dropPct = THROTTLE_FREQ_DROP_PCT) {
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

export function detectStuckCoreCores(histogramsByCore = {}) {
  const stuck = [];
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

export function parseJournalIsoTimestamps(text, referenceYear = new Date().getFullYear()) {
  const events = [];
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

export function correlateFanWithTemp(tempSeries = [], fanSeries = []) {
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

function estimateFanLag(tempSeries, fanSeries) {
  for (let i = 1; i < tempSeries.length; i += 1) {
    if ((tempSeries[i].c ?? 0) - (tempSeries[i - 1].c ?? 0) < 2) continue;
    const t0 = tempSeries[i].timestamp;
    const fan = fanSeries.find(f => (f.timestamp ?? 0) >= t0 && (f.rpm ?? 0) > (fanSeries[0]?.rpm ?? 0) + 100);
    if (fan) return (fan.timestamp ?? 0) - t0;
  }
  return null;
}

export function buildThermalTimeline({ freqSeries = [], tempSeries = [], journal = [], psi = [] }) {
  const points = [];
  for (const f of freqSeries) {
    points.push({ type: 'freq', timestamp: f.timestamp, mhz: f.mhz, core: f.core });
  }
  for (const t of tempSeries) {
    points.push({ type: 'temp', timestamp: t.timestamp, c: t.c, zone: t.zone });
  }
  for (const j of journal) {
    points.push({ type: 'journal', timestamp: j.timestamp, message: j.message, unit: j.unit });
  }
  for (const p of psi) {
    points.push({ type: 'psi', timestamp: p.timestamp, resource: p.resource, avg10: p.avg10 });
  }
  return points.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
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
}) {
  const t0 = throttleAt - windowMs;
  const hotProcesses = processes
    .filter(p => Number.isFinite(p.cpuPct) && p.timestamp >= t0 && p.timestamp <= throttleAt)
    .sort((a, b) => (b.cpuPct ?? 0) - (a.cpuPct ?? 0));
  const journalHits = journal.filter(e => e.timestamp >= t0 && e.timestamp <= throttleAt);
  const fanResponse = Number.isFinite(fanRpmAfter) && Number.isFinite(fanRpmBefore)
    ? fanRpmAfter - fanRpmBefore
    : null;
  const primary = hotProcesses[0] ?? gpuProcess ?? null;
  return {
    throttleAt,
    primarySuspect: primary,
    suspects: hotProcesses.slice(0, 5),
    journalHits: journalHits.slice(0, 8),
    psiMemory,
    fanResponse,
    tempDelta: Number.isFinite(tempAfter) && Number.isFinite(tempBefore) ? tempAfter - tempBefore : null,
    narrative: buildThermalNarrative(primary, fanResponse, tempBefore, tempAfter, gpuProcess),
  };
}

function buildThermalNarrative(suspect, fanResponse, tempBefore, tempAfter, gpuProcess) {
  const parts = [];
  if (suspect) {
    parts.push(`${suspect.comm ?? suspect.name} (PID ${suspect.pid}) was the top CPU consumer in the 2s pre-throttle window`);
  } else if (gpuProcess) {
    parts.push(`${gpuProcess.comm} (PID ${gpuProcess.pid}) had high GPU activity before throttle`);
  } else {
    parts.push('No dominant process identified in the pre-throttle window');
  }
  if (Number.isFinite(tempBefore) && Number.isFinite(tempAfter)) {
    parts.push(`temperature moved ${tempBefore.toFixed(1)}°C → ${tempAfter.toFixed(1)}°C`);
  }
  if (Number.isFinite(fanResponse)) {
    parts.push(fanResponse > 200 ? 'fan responded in time' : 'fan response was slow or insufficient');
  }
  return parts.join('; ') + '.';
}