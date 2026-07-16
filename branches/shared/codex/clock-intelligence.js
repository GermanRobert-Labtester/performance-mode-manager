// Chrony / NTP clock accuracy monitoring.

export const CLOCK_OFFSET_WARN_MS = 100;
export const CLOCK_OFFSET_CRITICAL_MS = 1000;

export function parseChronycTracking(text) {
  const src = String(text ?? '');
  const pick = re => {
    const m = re.exec(src);
    return m ? m[1].trim() : null;
  };
  const offsetStr = pick(/System time\s*:\s*([-\d.]+)\s*seconds/);
  const offsetSec = offsetStr != null ? Number.parseFloat(offsetStr) : null;
  const rmsStr = pick(/RMS offset\s*:\s*([-\d.]+)\s*seconds/);
  const freqStr = pick(/Frequency\s*:\s*([-\d.]+)\s*ppm/);
  const stratumStr = pick(/Stratum\s*:\s*(\d+)/);
  const leapStr = pick(/Leap status\s*:\s*(.+)/);
  const refTimeStr = pick(/Ref time \(UTC\)\s*:\s*(.+)/);
  const lastUpdateStr = pick(/Last update\s*:\s*(.+)/);
  const makestepThresholdSec = 1.0;
  const offsetMs = Number.isFinite(offsetSec) ? offsetSec * 1000 : null;
  const makestepHint = offsetMs != null && Math.abs(offsetMs) > makestepThresholdSec * 1000
    ? `chronyc -a makestep (offset ${offsetMs.toFixed(1)} ms > ${makestepThresholdSec}s threshold)`
    : null;
  return {
    offsetMs,
    rmsOffsetMs: Number.isFinite(Number.parseFloat(rmsStr)) ? Number.parseFloat(rmsStr) * 1000 : null,
    frequencyPpm: Number.isFinite(Number.parseFloat(freqStr)) ? Number.parseFloat(freqStr) : null,
    stratum: Number.isFinite(Number.parseInt(stratumStr, 10)) ? Number.parseInt(stratumStr, 10) : null,
    leapStatus: leapStr,
    refTimeUtc: refTimeStr,
    lastUpdate: lastUpdateStr,
    makestepThresholdSec,
    makestepHint,
  };
}

export function parseChronycActivity(text) {
  const sources = [];
  for (const line of String(text ?? '').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === 'Name' || cols[0] === 'MS') continue;
    if (/^\d/.test(cols[0])) continue;
    const name = cols[0];
    const reachable = !/\?/.test(line) && !/unreach/i.test(line);
    sources.push({ name, reachable, raw: line.trim() });
  }
  const online = sources.filter(s => s.reachable).length;
  return { sources, online, total: sources.length };
}

export function classifyClockOffset(offsetMs) {
  if (!Number.isFinite(offsetMs)) return { level: 'unknown', slow: false };
  const abs = Math.abs(offsetMs);
  if (abs >= CLOCK_OFFSET_CRITICAL_MS) return { level: 'critical', slow: true };
  if (abs >= CLOCK_OFFSET_WARN_MS) return { level: 'warning', slow: true };
  return { level: 'ok', slow: false };
}

export function appendClockHistory(history = [], sample, maxPoints = 288) {
  return [...history, sample].slice(-maxPoints);
}

export function buildClockSparkline(history = [], width = 24) {
  if (!history.length) return '';
  const values = history.map(h => h.offsetMs ?? 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const chars = '▁▂▃▄▅▆▇█';
  const step = Math.max(1, Math.floor(history.length / width));
  let out = '';
  for (let i = 0; i < history.length; i += step) {
    const v = values[i];
    const idx = Math.min(chars.length - 1, Math.floor(((v - min) / range) * (chars.length - 1)));
    out += chars[idx];
  }
  return out.slice(-width);
}