export const THP_POLICIES = new Set(['always', 'madvise', 'never']);

export const WORKLOADS = new Set(['desktop', 'audio', 'realtime', 'database', 'vm', 'server']);

export function asThpPolicy(value: unknown): string | null {
  if (typeof value !== 'string' || !THP_POLICIES.has(value)) return null;
  return value;
}

export function asWorkload(value: unknown): string | null {
  if (typeof value !== 'string' || !WORKLOADS.has(value)) return null;
  return value;
}

export function asTcpCongestionAlgo(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32) return null;
  if (!/^[a-z0-9_-]+$/.test(value)) return null;
  return value;
}

export function asRealtimePriority(value: unknown): number | null {
  const pri = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(pri) || pri < 1 || pri > 99) return null;
  return Math.trunc(pri);
}

export function asReadaheadKb(value: unknown): number | null {
  const kb = Number(value);
  return Number.isInteger(kb) && kb >= 16 && kb <= 4096 && (kb & (kb - 1)) === 0 ? kb : null;
}
