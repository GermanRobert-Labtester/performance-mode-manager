// Parse stress-ng stdout into cpu utilization + ops/sec metrics.

export function parseStressNgMetrics(text: unknown) {
  const raw = String(text ?? '');
  // Brief form used by some wrappers: "cpu: 98.2% 45231.4 ops/s"
  const brief = /cpu:?\s+([\d.]+)\s*%\s*(\d+\.?\d*)\s*ops\/s/i.exec(raw);
  if (brief) {
    return {
      cpuPercent: Number.parseFloat(brief[1] ?? ''),
      opsPerSec: Number.parseFloat(brief[2] ?? ''),
    };
  }
  // Real stress-ng --metrics table:
  //   stressor  bogo ops  real time  usr time  sys time  bogo ops/s …
  //   cpu         452314      10.00      9.90      0.05     45231.40
  const table = /^\s*cpu\s+(\d+(?:\.\d+)?)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/im.exec(raw);
  if (table) {
    const opsPerSec = Number.parseFloat(table[5] ?? '');
    const realTime = Number.parseFloat(table[2] ?? '');
    const usr = Number.parseFloat(table[3] ?? '');
    const sys = Number.parseFloat(table[4] ?? '');
    const cpuPercent = realTime > 0 ? ((usr + sys) / realTime) * 100 : null;
    return {
      cpuPercent: cpuPercent != null && Number.isFinite(cpuPercent) ? cpuPercent : null,
      opsPerSec: Number.isFinite(opsPerSec) ? opsPerSec : null,
    };
  }
  return null;
}
