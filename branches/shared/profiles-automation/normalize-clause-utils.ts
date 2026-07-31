// Shared clause normalisation utilities.
export function normalizeExecutable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const base = value.trim().split('/').pop();
  return base && /^[a-z0-9._+-]{1,64}$/i.test(base) ? base.toLowerCase() : null;
}

export function member<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && values.some(candidate => candidate === value);
}
