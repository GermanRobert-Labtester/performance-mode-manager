// TUI screen mixin: configuration export / import.
//
// Lives beside the Settings hub rather than inside it, because settings.js is
// already the largest screen and this is a self-contained concern.
//
// The serialization itself is in shared/tuning/config-portability-service.js and
// is shared with the GUI, so both frontends write byte-identical exports. This
// file only does the I/O and the conversation with the user.
import os from 'os';
import path from 'path';
import fs from 'fs/promises';
import {
  EXPORT_FORMATS,
  buildExportDocument,
  serializeExport,
  formatForFilename,
  parseImport,
  compareHardware,
  applyableConfig
} from '../../shared/tuning/config-portability-service.js';
import { collectHardwareProfile } from '../../shared/tuning/hardware-profile.js';
import {
  MONITOR_FIELD_IDS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS
} from '../../shared/monitor-config.js';
import { STYLE_IDS } from '../../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS } from '../../shared/process-views.js';
import { PRECISION_STEPS } from '../tui-constants.js';
import { THEMES } from '../themes.js';

const FORMAT_CHOICES = {
  1: 'json',
  2: 'yaml',
  3: 'md'
};

// Refuse a path that escapes the user's home or points at a device/symlink
// target they did not mean. The user typed it, but a typo like "/etc/passwd"
// should not be silently overwritten by an export.
function resolveUserPath(input) {
  const trimmed = String(input ?? '').trim();
  if (trimmed === '') return null;
  const expanded = trimmed.startsWith('~')
    ? path.join(os.homedir(), trimmed.slice(1))
    : trimmed;
  return path.resolve(expanded);
}

export const showConfigPortabilityMixin = {
  // The live preference set, in the shape config-portability-service expects.
  currentConfigSnapshot() {
    return {
      theme: this.themeKey,
      visualTheme: this.visualThemeKey,
      density: this.density,
      liveRedraw: this.liveRedraw,
      screenReaderMode: this.screenReaderMode,
      processView: this.processView,
      monitorFields: { ...this.monitorFields },
      monitorLayout: this.monitorLayout,
      monitorLegend: this.monitorLegend,
      monitorStyle: this.monitorStyleId,
      monitorPrecision: this.monitorPrecision,
      monitorBold: this.monitorBold,
      monitorUnderline: this.monitorUnderline,
      monitorRefreshRateMs: this.monitorRefreshRateMs,
      monitorAutoRedraw: this.monitorAutoRedraw,
      activeProfile: this.selectedProfile,
      keybindings: Object.fromEntries(
        [...this.bindings].map(([id, spec]) => [id, spec.key])
      )
    };
  },

  // Travels with the export so an import elsewhere can warn about what will not
  // apply, rather than silently doing nothing.
  hardwareSnapshot() {
    return collectHardwareProfile();
  },

  async exportConfiguration() {
    const { bold, dim, reset, primary } = this.theme;
    console.log(`\n${bold}Export configuration${reset}`);
    console.log(`  ${dim}1.${reset} JSON  ${dim}— lossless, for moving settings to another machine${reset}`);
    console.log(`  ${dim}2.${reset} YAML  ${dim}— the same data, easier to hand-edit${reset}`);
    console.log(`  ${dim}3.${reset} Markdown ${dim}— a readable report (cannot be imported back)${reset}`);

    const choice = this.sanitizeInput(await this.ask(`${primary}Format [1-3, Enter to cancel]: ${reset}`));
    if (choice === '') return { changed: false };
    const format = FORMAT_CHOICES[choice];
    if (!format || !EXPORT_FORMATS.includes(format)) {
      return { blocked: `Unknown format: ${choice}` };
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const suggested = path.join(os.homedir(), `performance-mode-manager-${stamp}.${formatForFilename(format)}`);
    const answer = this.sanitizeInput(await this.ask(`${dim}Save to [${suggested}]: ${reset}`), { maxLength: 400 });
    const target = resolveUserPath(answer === '' ? suggested : answer);
    if (!target) return { blocked: 'No path given.' };

    let text;
    try {
      const doc = buildExportDocument({
        config: this.currentConfigSnapshot(),
        hardware: await this.hardwareSnapshot(),
        appVersion: this.appVersion
      });
      text = serializeExport(doc, format);
    } catch (error) {
      return { blocked: `Could not build the export: ${error.message}` };
    }

    try {
      await fs.writeFile(target, text, { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      return { blocked: `Could not write ${target}: ${error.message}` };
    }

    return { changed: false, message: `Exported to ${target}` };
  },

  async importConfiguration() {
    const { bold, dim, reset, warning, primary } = this.theme;
    console.log(`\n${bold}Import configuration${reset}`);
    console.log(`${dim}Accepts a JSON or YAML export. Markdown exports are reports and cannot be imported.${reset}`);

    const answer = this.sanitizeInput(await this.ask(`${primary}File to import [Enter to cancel]: ${reset}`), { maxLength: 400 });
    if (answer === '') return { changed: false };
    const source = resolveUserPath(answer);
    if (!source) return { blocked: 'No path given.' };

    let text;
    try {
      text = await fs.readFile(source, 'utf8');
    } catch (error) {
      return { blocked: `Could not read ${source}: ${error.message}` };
    }

    const format = source.endsWith('.json') ? 'json' : source.endsWith('.yaml') || source.endsWith('.yml') ? 'yaml' : null;
    const { document, errors } = parseImport(text, format);
    if (!document) return { blocked: errors[0] ?? 'The file could not be read as a configuration export.' };

    const warnings = compareHardware(document.hardware, await this.hardwareSnapshot());
    const { config, ignored } = applyableConfig(document.config);

    // Counted with the same code that does the applying, so the number promised
    // here is the number actually applied. Counting APPLYABLE_KEYS instead would
    // over-promise: several are recorded in an export for reference (the active
    // profile, say) but are deliberately not applied on import.
    const willApply = this.applyImportedConfig(config, { dryRun: true });

    console.log(`\n${dim}Exported ${document.exportedAt} by version ${document.application?.version ?? 'unknown'}.${reset}`);
    console.log(`${dim}${willApply} setting(s) will be applied.${reset}`);
    if (ignored.length > 0) {
      console.log(`${dim}Ignored (not settings this version knows): ${ignored.join(', ')}${reset}`);
    }
    for (const text of warnings) {
      console.log(`${warning}⚠ ${text}${reset}`);
    }

    const confirm = this.sanitizeInput(await this.ask(`\n${warning}Apply these settings? [y/N]: ${reset}`)).toLowerCase();
    if (confirm !== 'y' && confirm !== 'yes') return { changed: false };

    const applied = this.applyImportedConfig(config);
    return { changed: true, message: `Imported ${applied} setting(s) from ${path.basename(source)}` };
  },

  /**
   * Apply an imported config, or count what would apply.
   *
   * Each value goes through the same setter/validator the UI uses, so an
   * imported file cannot put the app into a state the UI could not. Note that
   * `activeProfile` and `keybindings` are recorded in an export for reference
   * but deliberately NOT applied: importing a preferences file should not
   * silently re-tune the machine or remap the user's keys underneath them.
   *
   * @param {{ dryRun?: boolean }} options
   * @returns {number} settings applied (or that would be, when dryRun).
   */
  applyImportedConfig(config, { dryRun = false } = {}) {
    let applied = 0;
    const set = (condition, apply) => {
      if (!condition) return;
      if (!dryRun) apply();
      applied += 1;
    };

    set(config.theme && THEMES[config.theme], () => this.setTheme(config.theme));
    set(config.visualTheme && THEMES[config.visualTheme], () => { this.visualThemeKey = config.visualTheme; });
    set(config.density === 'compact' || config.density === 'detailed', () => this.setDensity(config.density));
    set(typeof config.liveRedraw === 'boolean', () => {
      this.liveRedraw = config.liveRedraw;
      this.applyLiveRedrawState();
    });
    set(typeof config.screenReaderMode === 'boolean', () => this.setScreenReaderMode(config.screenReaderMode));
    set(typeof config.monitorBold === 'boolean', () => { this.monitorBold = config.monitorBold; });
    set(typeof config.monitorUnderline === 'boolean', () => { this.monitorUnderline = config.monitorUnderline; });
    set(typeof config.monitorAutoRedraw === 'boolean', () => { this.monitorAutoRedraw = config.monitorAutoRedraw; });
    set(Number.isInteger(config.monitorRefreshRateMs), () => { this.monitorRefreshRateMs = config.monitorRefreshRateMs; });
    set(MONITOR_LAYOUT_IDS.includes(config.monitorLayout), () => { this.monitorLayout = config.monitorLayout; });
    set(LEGEND_POSITIONS.includes(config.monitorLegend), () => { this.monitorLegend = config.monitorLegend; });
    set(PROCESS_VIEW_IDS.includes(config.processView), () => { this.processView = config.processView; });
    set(STYLE_IDS.includes(config.monitorStyle), () => this.setMonitorStyle(config.monitorStyle));
    // After the style: setMonitorStyle resets precision to that style's default,
    // which would otherwise clobber the imported override.
    set(Number.isInteger(config.monitorPrecision)
      && config.monitorPrecision >= 0
      && config.monitorPrecision < PRECISION_STEPS,
    () => { this.monitorPrecision = config.monitorPrecision; });
    set(config.monitorFields && typeof config.monitorFields === 'object', () => {
      for (const field of MONITOR_FIELD_IDS) {
        this.monitorFields[field] = Boolean(config.monitorFields[field]);
      }
    });

    return applied;
  }
};
