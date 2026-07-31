// Export / import I/O helpers for config-portability screen.
import os from 'os';
import path from 'path';
import {
  EXPORT_FORMATS,
  formatForFilename,
  type ExportFormat,
} from '../../shared/tuning/config-portability-service.js';
import {
  type PortabilityHost,
  type PortabilityResult,
  resolveUserPath,
  writeExportFile,
  readAndPreviewImport,
  confirmAndApplyImport,
} from './config-portability-helpers.js';

const FORMAT_CHOICES: Record<string, ExportFormat> = {
  1: 'json',
  2: 'md',
};

export { resolveUserPath, type PortabilityResult, type PortabilityHost };

export async function runExportConfiguration(host: PortabilityHost): Promise<PortabilityResult> {
  const { bold, dim, reset, primary } = host.theme;
  console.log(`\n${bold}Export configuration${reset}`);
  console.log(`  ${dim}1.${reset} JSON  ${dim}— lossless, for moving settings to another machine${reset}`);
  console.log(`  ${dim}2.${reset} Markdown ${dim}— a readable report (cannot be imported back)${reset}`);

  const choice = host.sanitizeInput(await host.ask(`${primary}Format [1-2, Enter to cancel]: ${reset}`));
  if (choice === '') return { changed: false };
  const format = FORMAT_CHOICES[choice];
  if (!format || !(EXPORT_FORMATS as readonly string[]).includes(format)) {
    return { blocked: `Unknown format: ${choice}` };
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const suggested = path.join(os.homedir(), `performance-mode-manager-${stamp}.${formatForFilename(format)}`);
  const answer = host.sanitizeInput(await host.ask(`${dim}Save to [${suggested}]: ${reset}`), { maxLength: 400 });
  const target = resolveUserPath(answer === '' ? suggested : answer);
  if (!target) return { blocked: 'No path given.' };

  return writeExportFile(host, format, target);
}

export async function runImportConfiguration(host: PortabilityHost): Promise<PortabilityResult> {
  const { bold, dim, reset, warning, primary } = host.theme;
  console.log(`\n${bold}Import configuration${reset}`);
  console.log(`${dim}Accepts a JSON export. Markdown exports are reports and cannot be imported.${reset}`);

  const answer = host.sanitizeInput(await host.ask(`${primary}File to import [Enter to cancel]: ${reset}`), { maxLength: 400 });
  if (answer === '') return { changed: false };
  const source = resolveUserPath(answer);
  if (!source) return { blocked: 'No path given.' };

  const preview = await readAndPreviewImport(host, source);
  if (!('config' in preview)) return preview;

  const confirm = host.sanitizeInput(await host.ask(`\n${warning}Apply these settings? [y/N]: ${reset}`)).toLowerCase();
  if (confirm !== 'y' && confirm !== 'yes') return { changed: false };

  return confirmAndApplyImport(host, preview.config, source);
}
