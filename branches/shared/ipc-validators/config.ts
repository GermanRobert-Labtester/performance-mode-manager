import { EXPORT_FORMATS } from '../tuning/config-portability-service.js';
import { isJsonObject, type JsonObject } from '../safe-json.js';

export type ExportFormat = 'json' | 'md';

export function asExportFormat(value: unknown): ExportFormat | null {
  if (value !== 'json' && value !== 'md') return null;
  return EXPORT_FORMATS.includes(value) ? value : null;
}

/**
 * The renderer's snapshot of its own preferences.
 *
 * Deliberately shallow: this crosses the IPC boundary from a sandboxed
 * renderer, and the only thing main does with it is serialize it. Rejecting a
 * non-object stops a hostile or buggy renderer from handing us something that
 * makes serialization throw or emit a surprise.
 */
export function asExportConfig(value: unknown): JsonObject | null {
  if (!isJsonObject(value)) return null;
  return value;
}
