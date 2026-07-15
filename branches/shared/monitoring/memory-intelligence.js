// Pure memory/swap/zram/PSI parsing and recommendations (no I/O).

export const ZRAM_OPTIMAL_SWAPPINESS = 180;
export const ZRAM_OPTIMAL_PAGE_CLUSTER = 0;
export const PSI_SOME_WARN = 25;
export const PSI_SOME_CRITICAL = 50;
export const PSI_FULL_WARN = 10;
export const PSI_FULL_CRITICAL = 25;

const SIZE_SUFFIX = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 };

export function parseSizeToken(token) {
  if (token == null || token === '' || token === '0' || token === '0B') return 0;
  const raw = String(token).trim();
  const match = /^([\d.]+)([KMGT])?B?$/i.exec(raw);
  if (!match) return null;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;
  const suffix = match[2]?.toUpperCase();
  return suffix ? value * (SIZE_SUFFIX[suffix] ?? 1) : value;
}

export function parseZramctlOutput(text) {
  const lines = String(text ?? '').trim().split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const devices = [];
  for (const line of lines.slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 11) continue;
    const name = cols[0];
    const algorithm = cols[4];
    const compRatio = Number.parseFloat(cols[10]);
    const diskBytes = parseSizeToken(cols[1]);
    const dataBytes = parseSizeToken(cols[2]);
    const comprBytes = parseSizeToken(cols[3]);
    devices.push({
      name,
      algorithm,
      diskBytes,
      dataBytes,
      comprBytes,
      compRatio: Number.isFinite(compRatio) ? compRatio : null,
      mountpoint: cols[11] ?? null,
      memorySavedBytes: Number.isFinite(diskBytes) && Number.isFinite(comprBytes)
        ? Math.max(0, diskBytes - comprBytes)
        : null,
    });
  }
  return devices;
}

export function parseProcSwaps(text) {
  const lines = String(text ?? '').trim().split('\n').slice(1);
  return lines.map(line => {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3) return null;
    const filename = cols[0];
    return {
      filename,
      type: cols[1],
      sizeKb: Number.parseInt(cols[2], 10),
      usedKb: Number.parseInt(cols[3], 10),
      priority: Number.parseInt(cols[4], 10),
      isZram: /zram/i.test(filename),
    };
  }).filter(Boolean);
}

export function parseMemoryPsi(text) {
  const result = { some: null, full: null };
  for (const line of String(text ?? '').trim().split('\n')) {
    const kind = line.startsWith('some') ? 'some' : line.startsWith('full') ? 'full' : null;
    if (!kind) continue;
    const entry = {};
    for (const match of line.matchAll(/(avg10|avg60|avg300|total)=([\d.]+)/g)) {
      entry[match[1]] = Number.parseFloat(match[2]);
    }
    result[kind] = entry;
  }
  return result;
}

export function detectZswapZramConflict({ zramActive, zswapEnabled, swapEntries = [] }) {
  const hasZramSwap = zramActive || swapEntries.some(entry => entry?.isZram);
  if (!hasZramSwap || !zswapEnabled) {
    return { conflict: false, hasZramSwap, zswapEnabled: !!zswapEnabled };
  }
  return {
    conflict: true,
    hasZramSwap: true,
    zswapEnabled: true,
    recommendation: 'disable-zswap',
    detail: 'zram and zswap are both active — they compete as swap layers and usually hurt latency.',
  };
}

export function recommendZramAlgorithm({ algorithm, cpuConstrained = false }) {
  const current = String(algorithm ?? '').toLowerCase();
  if (!current) return null;
  if (cpuConstrained && current === 'zstd') {
    return {
      current,
      suggested: 'lzo',
      reason: 'lzo trades compression ratio for lower CPU cost on constrained CPUs.',
    };
  }
  if (!cpuConstrained && (current === 'lzo' || current === 'lzo-rle')) {
    return {
      current,
      suggested: 'zstd',
      reason: 'zstd improves compression ratio when CPU headroom is available.',
    };
  }
  return { current, suggested: null, reason: 'Algorithm matches the current workload profile.' };
}

export function zramVmTuningRecommendation({ zramActive, swappiness, pageCluster }) {
  if (!zramActive) return null;
  const issues = [];
  if (typeof swappiness === 'number' && swappiness !== ZRAM_OPTIMAL_SWAPPINESS) {
    issues.push({
      key: 'swappiness',
      current: swappiness,
      recommended: ZRAM_OPTIMAL_SWAPPINESS,
      reason: 'zram setups typically use vm.swappiness=180 so the kernel prefers compressed swap.',
    });
  }
  if (typeof pageCluster === 'number' && pageCluster !== ZRAM_OPTIMAL_PAGE_CLUSTER) {
    issues.push({
      key: 'pageCluster',
      current: pageCluster,
      recommended: ZRAM_OPTIMAL_PAGE_CLUSTER,
      reason: 'vm.page-cluster=0 avoids read-ahead bursts that add latency on zram swap-in.',
    });
  }
  return issues.length ? { issues } : null;
}

export function classifyMemoryPressure(psi) {
  const some10 = psi?.some?.avg10;
  const full10 = psi?.full?.avg10;
  if (!Number.isFinite(some10) && !Number.isFinite(full10)) {
    return { level: 'unknown', suggestions: [] };
  }
  const suggestions = [];
  let level = 'ok';
  if (Number.isFinite(full10) && full10 >= PSI_FULL_CRITICAL) {
    level = 'critical';
    suggestions.push('Suspend heavy containers or close memory-hungry apps immediately.');
    suggestions.push('Consider clearing page cache if safe (Diagnostics may offer a fix).');
  } else if (Number.isFinite(some10) && some10 >= PSI_SOME_CRITICAL) {
    level = 'critical';
    suggestions.push('Memory pressure is building — free RAM before the OOM killer intervenes.');
  } else if (Number.isFinite(full10) && full10 >= PSI_FULL_WARN) {
    level = 'warning';
    suggestions.push('Sustained memory stall detected — review swap and zram sizing.');
  } else if (Number.isFinite(some10) && some10 >= PSI_SOME_WARN) {
    level = 'warning';
    suggestions.push('Early memory pressure — close unused tabs/apps or increase zram size.');
  }
  return { level, some10, full10, suggestions };
}

export function summarizeZramDevices(devices) {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const totals = devices.reduce((acc, dev) => {
    acc.dataBytes += dev.dataBytes ?? 0;
    acc.comprBytes += dev.comprBytes ?? 0;
    acc.savedBytes += dev.memorySavedBytes ?? 0;
    if (Number.isFinite(dev.compRatio)) {
      acc.ratioSum += dev.compRatio;
      acc.ratioCount += 1;
    }
    return acc;
  }, { dataBytes: 0, comprBytes: 0, savedBytes: 0, ratioSum: 0, ratioCount: 0 });
  return {
    deviceCount: devices.length,
    avgCompRatio: totals.ratioCount ? totals.ratioSum / totals.ratioCount : null,
    totalDataBytes: totals.dataBytes,
    totalComprBytes: totals.comprBytes,
    totalSavedBytes: totals.savedBytes,
  };
}