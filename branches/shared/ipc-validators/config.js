import { EXPORT_FORMATS } from '../tuning/config-portability-service.js';

export function asExportFormat(value) {
  if (typeof value !== 'string' || !EXPORT_FORMATS.includes(value)) return null;
  return value;
}

/**
 * The renderer's snapshot of its own preferences.
 *
 * Deliberately shallow: this crosses the IPC boundary from a sandboxed
 * renderer, and the only thing main does with it is serialize it. Rejecting a
 * non-object stops a hostile or buggy renderer from handing us something that
 * makes serialization throw or emit a surprise.
 */
export function asExportConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}
