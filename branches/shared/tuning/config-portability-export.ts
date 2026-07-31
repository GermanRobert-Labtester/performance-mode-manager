// Config export builders (complexity split).
import type { JsonObject } from '../safe-json.js';

export type ExportFormat = 'json' | 'md';
export type ImportFormat = 'json';

export interface ExportDocument {
  schemaVersion: number;
  exportedAt: string;
  application: { name: string; version: string };
  hardware: JsonObject;
  config: JsonObject;
}

export interface BuildExportDocumentInput {
  readonly config?: unknown;
  readonly hardware?: unknown;
  readonly appVersion?: string;
}

export interface ParseImportResult {
  readonly document: ExportDocument | null;
  readonly errors: readonly string[];
}

export const EXPORT_SCHEMA_VERSION = 1;
export const EXPORT_FORMATS: readonly ExportFormat[] = Object.freeze(['json', 'md']);
export const IMPORT_FORMATS: readonly ImportFormat[] = Object.freeze(['json']);
export const MAX_IMPORT_BYTES = 1_000_000;

const FORMAT_EXTENSIONS: Readonly<Record<ExportFormat, string>> = Object.freeze({ json: 'json', md: 'md' });

const isPlainObject = (value: unknown): value is JsonObject => Boolean(value)
  && typeof value === 'object'
  && !Array.isArray(value);

export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!isPlainObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = sanitize(entry);
  }
  return out;
}

export function sanitizeObject(value: JsonObject): JsonObject {
  const sanitized = sanitize(value);
  return isPlainObject(sanitized) ? sanitized : {};
}

/**
 * Build the document that gets serialized.
 *
 * The hardware profile travels with the config so an import onto a different
 * machine can warn rather than silently applying settings that mean nothing
 * there (an AMD GPU power limit on an Intel laptop, say).
 */
export function buildExportDocument({ config, hardware, appVersion }: BuildExportDocumentInput = {}): ExportDocument {
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    application: {
      name: 'performance-mode-manager',
      version: appVersion ?? 'unknown'
    },
    // Cloned, so a later mutation by the caller cannot rewrite an exported doc.
    hardware: sanitizeObject(isPlainObject(hardware) ? hardware : {}),
    config: sanitizeObject(isPlainObject(config) ? config : {}),
  };
}

const escapeCell = (value: unknown): string => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

const renderRows = (rows: readonly (readonly [string, unknown])[]): string => [
  '| Setting | Value |',
  '| --- | --- |',
  ...rows.map(([key, value]) => `| ${escapeCell(key)} | ${escapeCell(value)} |`)
].join('\n');

// Flatten so nested config renders as "monitor.rate" rather than "[object Object]".
export function flatten(
  value: unknown,
  prefix = '',
  out: Array<[string, unknown]> = [],
): Array<[string, unknown]> {
  for (const [key, entry] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(entry)) flatten(entry, path, out);
    else out.push([path, Array.isArray(entry) ? entry.join(', ') : entry]);
  }
  return out;
}

export function toMarkdown(doc: ExportDocument): string {
  const sections = [
    `# Performance Mode Manager — configuration export`,
    '',
    `Exported ${doc.exportedAt} by version ${doc.application?.version ?? 'unknown'}.`,
    '',
    '> This is a human-readable report. To move settings to another machine,',
    '> export as JSON instead — Markdown cannot be imported back.',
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
 * @param {'json'|'md'} format
 * @returns {string}
 * @throws on an unknown format — guessing would write a file the user cannot use.
 */
export function serializeExport(doc: ExportDocument, format: ExportFormat): string {
  if (!EXPORT_FORMATS.includes(format)) {
    throw new Error(`Unknown export format "${format}". Expected one of: ${EXPORT_FORMATS.join(', ')}.`);
  }
  if (format === 'json') return `${JSON.stringify(doc, null, 2)}\n`;
  return toMarkdown(doc);
}

/** @returns {string | null} the file extension for a format. */
export function formatForFilename(format: ExportFormat): string {
  return FORMAT_EXTENSIONS[format] ?? null;
}

export function detectFormat(text: string): ExportFormat {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('#')) return 'md';
  return 'json';
}

