export interface CcacheStats {
  hits: number;
  misses: number;
  hitRate: number | null;
  cacheSize: number | null;
  maxSize: number | null;
}

export interface CcacheAdviceInput extends CcacheStats {
  freeGb: number | null;
}

export function parseCcacheStats(text: unknown): CcacheStats {
  const values = new Map<string, number>();
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*([^:]+):\s*([\d.]+)\s*$/.exec(line);
    const label = match?.[1];
    const rawValue = match?.[2];
    if (!label || !rawValue) continue;
    const value = Number(rawValue);
    if (Number.isFinite(value)) values.set(label.trim().toLowerCase(), value);
  }
  const hits = values.get('cache hit (direct)') ?? 0;
  const misses = values.get('cache miss') ?? 0;
  return {
    hits,
    misses,
    hitRate: hits + misses ? hits / (hits + misses) : null,
    cacheSize: values.get('cache size (gb)') ?? null,
    maxSize: values.get('max cache size (gb)') ?? null,
  };
}

export function adviseCcache({ hitRate, cacheSize, maxSize, freeGb }: CcacheAdviceInput): string[] {
  const advice: string[] = [];
  const lowHitRate = hitRate !== null && Number.isFinite(hitRate) && hitRate < 0.5;
  if (lowHitRate) {
    advice.push('Low hit rate: verify compiler wrappers and build paths are stable.');
  }
  const hasFreeSpace = freeGb !== null && Number.isFinite(freeGb);
  const hasCacheSize = cacheSize !== null && Number.isFinite(cacheSize);
  const canGrowCache = hasFreeSpace && hasCacheSize && freeGb > 20 && cacheSize < 10;
  if (canGrowCache) {
    advice.push('Increase max_size; enough free disk is available for a larger compile cache.');
  }
  const hasMaxSize = maxSize !== null && Number.isFinite(maxSize);
  const cacheNearFull = hasMaxSize && hasCacheSize && cacheSize >= maxSize * 0.95;
  if (cacheNearFull) {
    advice.push('Cache is nearly full; increase max_size or prune obsolete projects.');
  }
  return advice;
}
