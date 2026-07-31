export function asFindingId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return null;
  if (!/^[a-z0-9][a-z0-9:_-]*$/i.test(value)) return null;
  return value;
}
