export const SESSION_EXPORT_FORMATS = Object.freeze(['markdown', 'json', 'html'] as const);
export type SessionExportFormat = (typeof SESSION_EXPORT_FORMATS)[number];

/**
 * Validate session-export format from the sandboxed renderer.
 *
 * @param {unknown} value
 * @returns {'markdown' | 'json' | 'html' | null}
 */
export function asSessionExportFormat(value: unknown): SessionExportFormat | null {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase();
  if (lower === 'markdown' || lower === 'json' || lower === 'html') return lower;
  return null;
}
