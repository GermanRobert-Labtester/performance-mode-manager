export const SESSION_EXPORT_FORMATS = Object.freeze(['markdown', 'json', 'html']);

/**
 * Validate session-export format from the sandboxed renderer.
 *
 * @param {unknown} value
 * @returns {'markdown' | 'json' | 'html' | null}
 */
export function asSessionExportFormat(value) {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase();
  return SESSION_EXPORT_FORMATS.includes(lower) ? lower : null;
}