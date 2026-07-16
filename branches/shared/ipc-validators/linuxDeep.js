function hasDisallowedControlChars(text) {
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code <= 0x1f && code !== 0x09) return true;
    if (code >= 0x7f && code <= 0x9f) return true;
  }
  return false;
}

export function asLinuxDeepQuery(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (hasDisallowedControlChars(trimmed)) return null;
  return trimmed;
}