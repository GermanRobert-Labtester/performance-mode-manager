// Config import/compare helpers (complexity split).
import type { JsonObject } from '../safe-json.js';
import {
  EXPORT_SCHEMA_VERSION,
  MAX_IMPORT_BYTES,
  type ExportDocument,
  type ExportFormat,
  type ParseImportResult,
} from './config-portability-export.js';
import { sanitize, sanitizeObject, detectFormat, IMPORT_FORMATS } from './config-portability-export.js';

const APPLYABLE_KEYS = Object.freeze([
  'theme', 'visualTheme', 'density', 'effects', 'fontScale', 'zoomFactor',
  'activeProfile', 'keybindings', 'liveRedraw', 'screenReaderMode',
  'processView', 'monitorFields', 'monitorLayout', 'monitorLegend',
  'monitorStyle', 'monitorPrecision', 'monitorBold', 'monitorUnderline',
  'monitorRefreshRateMs', 'monitorAutoRedraw', 'tunables',
  'triggerThresholds', 'customRules'
]);

const MEMORY_TOLERANCE = 0.1;

const isPlainObject = (value: unknown): value is JsonObject => Boolean(value)
  && typeof value === 'object'
  && !Array.isArray(value);

export function importFailure(message: string): ParseImportResult {
  return { document: null, errors: [message] };
}

export function validateImportText(text: unknown): string | ParseImportResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return importFailure('The file is empty.');
  }
  if (text.length > MAX_IMPORT_BYTES) {
    return importFailure(`The file is too large to be a configuration export (limit ${MAX_IMPORT_BYTES} bytes).`);
  }
  return text;
}

export function resolveImportFormat(text: string, format: ExportFormat | null): ExportFormat | ParseImportResult {
  const resolved = format ?? detectFormat(text);
  if (resolved === 'md') {
    return importFailure('Markdown exports are human-readable reports and cannot be imported. Use the JSON export instead.');
  }
  if (!IMPORT_FORMATS.includes(resolved)) {
    return importFailure(`Unknown import format "${resolved}".`);
  }
  return resolved;
}

export function parseImportJson(text: string): JsonObject | ParseImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return importFailure(`Could not parse the file as JSON: ${message}`);
  }
  if (!isPlainObject(parsed)) {
    return importFailure('The file does not contain a configuration object.');
  }
  const sanitized = sanitize(parsed);
  if (!isPlainObject(sanitized)) {
    return importFailure('The file does not contain a configuration object.');
  }
  return sanitized;
}

export function validateSchemaVersion(schemaVersion: unknown): number | ParseImportResult {
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    return importFailure('The file has no schema version, so it is not a configuration export from this app.');
  }
  if (schemaVersion > EXPORT_SCHEMA_VERSION) {
    return importFailure(
      `This export came from a newer version of the app (schema ${schemaVersion}, this build understands ${EXPORT_SCHEMA_VERSION}). Importing it could silently drop settings.`,
    );
  }
  return schemaVersion;
}

export function buildImportDocument(document: JsonObject, schemaVersion: number): ExportDocument {
  const config = isPlainObject(document.config) ? document.config : {};
  const hardware = isPlainObject(document.hardware) ? document.hardware : {};
  const application = isPlainObject(document.application) ? document.application : {};
  const version = typeof application.version === 'string' ? application.version : 'unknown';
  return {
    schemaVersion,
    exportedAt: typeof document.exportedAt === 'string' ? document.exportedAt : '',
    application: { name: 'performance-mode-manager', version },
    config,
    hardware,
  };
}

/**
 * Parse an exported document.
 *
 * Never throws: every failure is a message in `errors`, because this is fed by a
 * file the user picked and a bad pick must not take the app down.
 *
 * @returns {{ document: object | null, errors: string[] }}
 */
export function parseImport(text: unknown, format: ExportFormat | null = null): ParseImportResult {
  const textOrErr = validateImportText(text);
  if (typeof textOrErr !== 'string') return textOrErr;

  const formatOrErr = resolveImportFormat(textOrErr, format);
  if (typeof formatOrErr !== 'string') return formatOrErr;

  const docOrErr = parseImportJson(textOrErr);
  if (!isPlainObject(docOrErr) || 'errors' in docOrErr) return docOrErr as ParseImportResult;

  const versionOrErr = validateSchemaVersion(docOrErr.schemaVersion);
  if (typeof versionOrErr !== 'number') return versionOrErr;

  return { document: buildImportDocument(docOrErr, versionOrErr), errors: [] };
}

const differs = (a: unknown, b: unknown): boolean => a != null && b != null && a !== b;

/**
 * What will not carry across from the exporting machine to this one.
 *
 * Silent when either profile is unknown: an older export predates the hardware
 * record, and warning that every field "differs from unknown" is pure noise.
 *
 * @returns {string[]} human-readable warnings.
 */
export function compareHardware(exported: unknown, current: unknown): string[] {
  if (!isPlainObject(exported) || !isPlainObject(current)) return [];
  if (Object.keys(exported).length === 0 || Object.keys(current).length === 0) return [];

  const warnings: string[] = [];

  if (differs(exported.cpuVendor, current.cpuVendor)) {
    warnings.push(
      `This profile was created on ${exported.cpuModel || exported.cpuVendor}; this system has `
      + `${current.cpuModel || current.cpuVendor}. CPU-specific tuning (RyzenAdj power limits, `
      + `P-State and EPP settings) will be ignored.`
    );
  }

  if (differs(exported.gpuVendor, current.gpuVendor)) {
    warnings.push(
      `The profile targets ${exported.gpuVendor} graphics; this system has ${current.gpuVendor}. `
      + `GPU power limit and DPM settings will be ignored.`
    );
  }

  if (differs(exported.distroId, current.distroId)) {
    warnings.push(
      `The profile was created on ${exported.distroId}; this system runs ${current.distroId}. `
      + `Package and boot-loader actions may not apply.`
    );
  }

  const exportedMemory = Number(exported.totalMemoryBytes);
  const currentMemory = Number(current.totalMemoryBytes);
  if (Number.isFinite(exportedMemory) && Number.isFinite(currentMemory) && exportedMemory > 0) {
    const delta = Math.abs(exportedMemory - currentMemory) / exportedMemory;
    if (delta > MEMORY_TOLERANCE) {
      const gb = (bytes: number): string => (bytes / 1e9).toFixed(1);
      warnings.push(
        `The profile was created on a system with ${gb(exportedMemory)} GB of memory; this one has `
        + `${gb(currentMemory)} GB. zram sizing and swappiness may not suit this machine.`
      );
    }
  }

  return warnings;
}

/**
 * Split an imported config into what this build can apply and what it cannot.
 *
 * @returns {{ config: object, ignored: string[] }}
 */
export function applyableConfig(config: unknown): { config: JsonObject; ignored: string[] } {
  if (!isPlainObject(config)) return { config: {}, ignored: [] };
  const applyable: JsonObject = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(config)) {
    if (APPLYABLE_KEYS.includes(key)) applyable[key] = value;
    else ignored.push(key);
  }
  return { config: applyable, ignored };
}
