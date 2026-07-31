export function asSystemdUnit(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 128) return null;
  if (!/^[a-zA-Z0-9@._-]+\.(service|timer|socket)$/.test(value)) return null;
  return value;
}

export function asCronEntryId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) return null;
  if (/[\0\n\r;`$]/.test(value)) return null;
  return value;
}

export function asDropInFilename(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]+\.conf$/.test(value)) return null;
  return value;
}

export function asDropInContent(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 16_384) return null;
  if (/[\0]/.test(value)) return null;
  return value;
}
