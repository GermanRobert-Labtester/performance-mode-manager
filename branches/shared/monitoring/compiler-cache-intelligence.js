export function parseCcacheStats(text) {
  const values = {};
  for (const line of String(text).split('\n')) {
    const match = /^\s*([^:]+):\s*([\d.]+)\s*$/.exec(line);
    if (match) values[match[1].trim().toLowerCase()] = Number(match[2]);
  }
  const hits = values['cache hit (direct)'] ?? 0; const misses = values['cache miss'] ?? 0;
  return { hits, misses, hitRate: hits + misses ? hits / (hits + misses) : null, cacheSize: values['cache size (gb)'] ?? null, maxSize: values['max cache size (gb)'] ?? null };
}

export function adviseCcache({ hitRate, cacheSize, maxSize, freeGb }) {
  const advice = [];
  if (Number.isFinite(hitRate) && hitRate < 0.5) advice.push('Low hit rate: verify compiler wrappers and build paths are stable.');
  if (Number.isFinite(freeGb) && Number.isFinite(cacheSize) && freeGb > 20 && cacheSize < 10) advice.push('Increase max_size; enough free disk is available for a larger compile cache.');
  if (Number.isFinite(maxSize) && Number.isFinite(cacheSize) && cacheSize >= maxSize * 0.95) advice.push('Cache is nearly full; increase max_size or prune obsolete projects.');
  return advice;
}
