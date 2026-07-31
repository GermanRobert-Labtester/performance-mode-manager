// Shared helpers for config export/import I/O.
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import {
  buildExportDocument,
  serializeExport,
  parseImport,
  compareHardware,
  applyableConfig,
  type ExportFormat,
} from '../../shared/tuning/config-portability-service.js';

export type PortabilityResult =
  | { changed: false; message?: string }
  | { blocked: string }
  | { changed: true; message: string };

export type PortabilityHost = {
  theme: {
    bold: string;
    dim: string;
    reset: string;
    primary: string;
    warning: string;
  };
  appVersion?: string;
  sanitizeInput(value: unknown, opts?: { maxLength?: number }): string;
  ask(prompt: string): Promise<unknown>;
  currentConfigSnapshot(): Record<string, unknown>;
  hardwareSnapshot(): Promise<unknown> | unknown;
  applyImportedConfig(config: Record<string, unknown>, opts?: { dryRun?: boolean }): number;
};

// Refuse a path that escapes the user's home or points at a device/symlink
// target they did not mean. The user typed it, but a typo like "/etc/passwd"
// should not be silently overwritten by an export.
export function resolveUserPath(input: unknown): string | null {
  const trimmed = String(input ?? '').trim();
  if (trimmed === '') return null;
  const expanded = trimmed.startsWith('~')
    ? path.join(os.homedir(), trimmed.slice(1))
    : trimmed;
  return path.resolve(expanded);
}

export async function writeExportFile(
  host: PortabilityHost,
  format: string,
  target: string,
): Promise<PortabilityResult> {
  let text: string;
  try {
    const doc = buildExportDocument({
      config: host.currentConfigSnapshot(),
      hardware: await host.hardwareSnapshot(),
      appVersion: host.appVersion,
    });
    text = serializeExport(doc, format as ExportFormat);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { blocked: `Could not build the export: ${message}` };
  }

  try {
    await fs.writeFile(target, text, { encoding: 'utf8', mode: 0o600 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { blocked: `Could not write ${target}: ${message}` };
  }

  return { changed: false, message: `Exported to ${target}` };
}

export type ImportPreview =
  | PortabilityResult
  | { config: Record<string, unknown> };

export async function readAndPreviewImport(
  host: PortabilityHost,
  source: string,
): Promise<ImportPreview> {
  const { dim, reset, warning } = host.theme;
  let text: string;
  try {
    text = await fs.readFile(source, 'utf8');
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { blocked: `Could not read ${source}: ${message}` };
  }

  const format = source.endsWith('.json') ? 'json' : null;
  const { document, errors } = parseImport(text, format);
  if (!document) {
    return { blocked: errors[0] ?? 'The file could not be read as a configuration export.' };
  }

  const warnings = compareHardware(document.hardware, await host.hardwareSnapshot());
  const { config, ignored } = applyableConfig(document.config);
  const willApply = host.applyImportedConfig(config, { dryRun: true });

  console.log(`\n${dim}Exported ${document.exportedAt} by version ${document.application?.version ?? 'unknown'}.${reset}`);
  console.log(`${dim}${willApply} setting(s) will be applied.${reset}`);
  if (ignored.length > 0) {
    console.log(`${dim}Ignored (not settings this version knows): ${ignored.join(', ')}${reset}`);
  }
  for (const warn of warnings) {
    console.log(`${warning}⚠ ${warn}${reset}`);
  }

  return { config };
}

export function confirmAndApplyImport(
  host: PortabilityHost,
  config: Record<string, unknown>,
  source: string,
): PortabilityResult {
  const applied = host.applyImportedConfig(config);
  return { changed: true, message: `Imported ${applied} setting(s) from ${path.basename(source)}` };
}
