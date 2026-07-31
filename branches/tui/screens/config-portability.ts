// TUI screen mixin: configuration export / import.
//
// Lives beside the Settings hub rather than inside it, because settings.js is
// already the largest screen and this is a self-contained concern.
//
// The serialization itself is in shared/tuning/config-portability-service.js and
// is shared with the GUI, so both frontends write byte-identical exports. This
// file only does the I/O and the conversation with the user.
import {
  MONITOR_FIELD_IDS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS
} from '../../shared/monitor-config.js';
import { STYLE_IDS } from '../../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS } from '../../shared/process-views.js';
import { collectHardwareProfile } from '../../shared/tuning/hardware-profile.js';
import { PRECISION_STEPS } from '../tui-constants.js';
import { THEMES } from '../themes.js';
import {
  runExportConfiguration,
  runImportConfiguration,
  type PortabilityHost,
} from './config-portability-io.js';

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
    return runExportConfiguration(this as PortabilityHost);
  },

  async importConfiguration() {
    return runImportConfiguration(this as PortabilityHost);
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
    const precisionOk = Number.isInteger(config.monitorPrecision)
      && config.monitorPrecision >= 0
      && config.monitorPrecision < PRECISION_STEPS;
    set(precisionOk, () => { this.monitorPrecision = config.monitorPrecision; });
    set(config.monitorFields && typeof config.monitorFields === 'object', () => {
      for (const field of MONITOR_FIELD_IDS) {
        this.monitorFields[field] = Boolean(config.monitorFields[field]);
      }
    });

    return applied;
  }
};
