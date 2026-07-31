/** Shared control-char filter for free-text IPC query validators. */
export function hasDisallowedControlChars(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code === undefined) continue;
    if (code <= 0x1f && code !== 0x09) return true;
    if (code >= 0x7f && code <= 0x9f) return true;
  }
  return false;
}

/** Trimmed free-text query: non-empty, ≤512 chars, no control chars. */
export function asBoundedQuery(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (hasDisallowedControlChars(trimmed)) return null;
  return trimmed;
}
