// Export and import the app's configuration.
//
// Export ships three formats, each for a different job:
//   json — the lossless interchange format; what a script would read.
//   yaml — the same document, for humans who want to hand-edit before importing.
//   md   — a human-readable report. Export ONLY: Markdown is prose with tables,
//          not a config format, so importing it back is not offered rather than
//          half-supported.
//
// Import accepts json and yaml. Both parse to the same document shape, so a
// round-trip through either is identical (a test pins this) — which format the
// user happened to pick must never change what they get back.
//
// Pure: this module builds and parses strings. It never touches the filesystem,
// so it is testable without one and either frontend can own its own I/O.

import yaml from 'js-yaml';

/** Bumped when the document shape changes incompatibly. */
export const EXPORT_SCHEMA_VERSION = 1;

export const EXPORT_FORMATS = Object.freeze(['json', 'yaml', 'md']);
export const IMPORT_FORMATS = Object.freeze(['json', 'yaml']);

/**
 * Refuse anything larger than this before handing it to a parser. A real export
 * is a few KB; a megabyte of YAML is a mistake or an attack (YAML's alias
 * expansion can turn a small file into an enormous object graph).
 */
export const MAX_IMPORT_BYTES = 1_000_000;

// Settings an import is allowed to apply. Anything else is reported and dropped:
// silently applying an unknown key from a file written by another version would
// let a config leak state this build cannot validate.
const APPLYABLE_KEYS = Object.freeze([
  'theme',
  'visualTheme',
  'density',
  'effects',
  'fontScale',
  'zoomFactor',
  'activeProfile',
  'keybindings',
  'liveRedraw',
  'screenReaderMode',
  'processView',
  'monitorFields',
  'monitorLayout',
  'monitorLegend',
  'monitorStyle',
  'monitorPrecision',
  'monitorBold',
  'monitorUnderline',
  'monitorRefreshRateMs',
  'monitorAutoRedraw',
  'tunables',
  'triggerThresholds',
  'customRules'
]);

// Memory within this fraction of the export's is "the same size" — RAM is
// reported slightly differently across kernels and a 2% delta is not news.
const MEMORY_TOLERANCE = 0.1;

const FORMAT_EXTENSIONS = Object.freeze({ json: 'json', yaml: 'yaml', md: 'md' });

const isPlainObject = value => Boolean(value)
  && typeof value === 'object'
  && !Array.isArray(value);

// Deep clone that drops prototype-polluting keys. Both JSON.parse and
// yaml.load can produce a literal "__proto__" key, and assigning it later is
// what turns a config file into a prototype-pollution vector.
function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = sanitize(entry);
  }
  return out;
}

/**
 * Build the document that gets serialized.
 *
 * The hardware profile travels with the config so an import onto a different
 * machine can warn rather than silently applying settings that mean nothing
 * there (an AMD GPU power limit on an Intel laptop, say).
 */
export function buildExportDocument({ config, hardware, appVersion } = {}) {
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    application: {
      name: 'performance-mode-manager',
      version: appVersion ?? 'unknown'
    },
    // Cloned, so a later mutation by the caller cannot rewrite an exported doc.
    hardware: sanitize(isPlainObject(hardware) ? hardware : {}),
    config: sanitize(isPlainObject(config) ? config : {})
  };
}

const escapeCell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

const renderRows = (rows) => [
  '| Setting | Value |',
  '| --- | --- |',
  ...rows.map(([key, value]) => `| ${escapeCell(key)} | ${escapeCell(value)} |`)
].join('\n');

// Flatten so nested config renders as "monitor.rate" rather than "[object Object]".
function flatten(value, prefix = '', out = []) {
  for (const [key, entry] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(entry)) flatten(entry, path, out);
    else out.push([path, Array.isArray(entry) ? entry.join(', ') : entry]);
  }
  return out;
}

function toMarkdown(doc) {
  const sections = [
    `# Performance Mode Manager — configuration export`,
    '',
    `Exported ${doc.exportedAt} by version ${doc.application?.version ?? 'unknown'}.`,
    '',
    '> This is a human-readable report. To move settings to another machine,',
    '> export as JSON or YAML instead — Markdown cannot be imported back.',
    ''
  ];

  const hardware = flatten(doc.hardware);
  if (hardware.length > 0) {
    sections.push('## Hardware profile', '', renderRows(hardware), '');
  }

  const config = flatten(doc.config);
  sections.push('## Configuration', '');
  sections.push(config.length > 0 ? renderRows(config) : '_No settings recorded._');
  sections.push('');

  return sections.join('\n');
}

/**
 * @param {object} doc from buildExportDocument
 * @param {'json'|'yaml'|'md'} format
 * @returns {string}
 * @throws on an unknown format — guessing would write a file the user cannot use.
 */
export function serializeExport(doc, format) {
  if (!EXPORT_FORMATS.includes(format)) {
    throw new Error(`Unknown export format "${format}". Expected one of: ${EXPORT_FORMATS.join(', ')}.`);
  }
  if (format === 'json') return `${JSON.stringify(doc, null, 2)}\n`;
  if (format === 'yaml') return yaml.dump(doc, { indent: 2, lineWidth: 100, noRefs: true });
  return toMarkdown(doc);
}

/** @returns {string | null} the file extension for a format. */
export function formatForFilename(format) {
  return FORMAT_EXTENSIONS[format] ?? null;
}

function detectFormat(text) {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.startsWith('#')) return 'md';
  return 'yaml';
}

/**
 * Parse an exported document.
 *
 * Never throws: every failure is a message in `errors`, because this is fed by a
 * file the user picked and a bad pick must not take the app down.
 *
 * @returns {{ document: object | null, errors: string[] }}
 */
export function parseImport(text, format = null) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { document: null, errors: ['The file is empty.'] };
  }
  if (text.length > MAX_IMPORT_BYTES) {
    return { document: null, errors: [`The file is too large to be a configuration export (limit ${MAX_IMPORT_BYTES} bytes).`] };
  }

  const resolved = format ?? detectFormat(text);
  if (resolved === 'md') {
    return {
      document: null,
      errors: ['Markdown exports are human-readable reports and cannot be imported. Use the JSON or YAML export instead.']
    };
  }
  if (!IMPORT_FORMATS.includes(resolved)) {
    return { document: null, errors: [`Unknown import format "${resolved}".`] };
  }

  let parsed;
  try {
    // yaml.load handles JSON too (JSON is a YAML subset) but the explicit split
    // keeps error messages accurate about what the user actually gave us.
    parsed = resolved === 'json' ? JSON.parse(text) : yaml.load(text);
  } catch (error) {
    return { document: null, errors: [`Could not parse the file as ${resolved.toUpperCase()}: ${error.message}`] };
  }

  if (!isPlainObject(parsed)) {
    return { document: null, errors: ['The file does not contain a configuration object.'] };
  }

  const document = sanitize(parsed);

  if (!Number.isInteger(document.schemaVersion)) {
    return { document: null, errors: ['The file has no schema version, so it is not a configuration export from this app.'] };
  }
  if (document.schemaVersion > EXPORT_SCHEMA_VERSION) {
    return {
      document: null,
      errors: [`This export came from a newer version of the app (schema ${document.schemaVersion}, this build understands ${EXPORT_SCHEMA_VERSION}). Importing it could silently drop settings.`]
    };
  }

  if (!isPlainObject(document.config)) document.config = {};
  if (!isPlainObject(document.hardware)) document.hardware = {};

  return { document, errors: [] };
}

const differs = (a, b) => a != null && b != null && a !== b;

/**
 * What will not carry across from the exporting machine to this one.
 *
 * Silent when either profile is unknown: an older export predates the hardware
 * record, and warning that every field "differs from unknown" is pure noise.
 *
 * @returns {string[]} human-readable warnings.
 */
export function compareHardware(exported, current) {
  if (!isPlainObject(exported) || !isPlainObject(current)) return [];
  if (Object.keys(exported).length === 0 || Object.keys(current).length === 0) return [];

  const warnings = [];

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
      const gb = bytes => (bytes / 1e9).toFixed(1);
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
export function applyableConfig(config) {
  if (!isPlainObject(config)) return { config: {}, ignored: [] };
  const applyable = {};
  const ignored = [];
  for (const [key, value] of Object.entries(config)) {
    if (APPLYABLE_KEYS.includes(key)) applyable[key] = value;
    else ignored.push(key);
  }
  return { config: applyable, ignored };
}
