// TUI Settings hub: one screen that owns every persisted preference.
import {
  MONITOR_LAYOUTS, LEGEND_POSITIONS, DEFAULT_LAYOUT, DEFAULT_LEGEND
} from '../../shared/monitor-config.js';
import { STYLE_IDS, getStyle } from '../../shared/monitor-styles.js';
import { PROCESS_VIEWS, PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW } from '../../shared/process-views.js';
import {
  loadDeveloperSettings,
  DEVELOPER_CAUTION,
  getSudoCachePreset,
  createSessionAuthPolicy,
} from '../../shared/qol/developer-settings.js';
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import { applySettingsChoiceImpl } from './settings-choices.js';
import { runSettingsLoop } from './settings-loop.js';

export const showSettingsMixin = {
  async ensureDeveloperSettingsLoaded() {
    if (!this._sessionAuthPolicy) {
      this._sessionAuthPolicy = createSessionAuthPolicy();
      sensitiveAuth.resetSessionSafetyDefaults();
      sensitiveAuth.setAuthPolicy({
        cacheMs: getSudoCachePreset(this._sessionAuthPolicy.sudoCachePresetId).ms,
        scope: this._sessionAuthPolicy.sudoCacheScope,
      });
    }
    if (this._developerSettingsLoaded) return this.developerModeEnabled === true;
    try {
      const snap = await loadDeveloperSettings();
      this.developerModeEnabled = snap.developerModeEnabled === true;
    } catch {
      this.developerModeEnabled = false;
    }
    this._developerSettingsLoaded = true;
    return this.developerModeEnabled === true;
  },

  settingsRows() {
    const { dim, reset, success, primary, warning, danger } = this.theme;
    const onOff = value => (value ? `${success}ON${reset}` : `${dim}off${reset}`);
    const layoutName = MONITOR_LAYOUTS.find(l => l.id === this.monitorLayout)?.name ?? this.monitorLayout;
    const viewName = PROCESS_VIEWS.find(v => v.id === this.processView)?.label ?? this.processView;
    const devOn = this.developerModeEnabled === true;
    return [
      { section: 'Appearance' },
      { key: '1', label: 'Theme', value: `${primary}${this.theme.name}${reset}`, hint: 'opens the gallery' },
      { key: '2', label: 'Density', value: this.density, hint: 'detailed / compact' },
      { key: '3', label: 'Live redraw', value: onOff(this.liveRedraw), hint: 'redraw menu while idle' },
      { key: '4', label: 'Screen reader mode', value: onOff(this.screenReaderMode), hint: 'linear, no-color output' },
      { section: 'System Monitor defaults' },
      { key: '5', label: 'Refresh rate', value: `${(this.monitorRefreshRateMs / 1000).toFixed(1)}s`, hint: 'monitor sampling interval' },
      { key: '6', label: 'Style', value: getStyle(this.monitorStyleId).name, hint: 'glyphs, weights, accent' },
      { key: '7', label: 'Layout', value: layoutName, hint: 'panel arrangement' },
      { key: '8', label: 'Legend', value: this.monitorLegend, hint: 'field key position' },
      { key: '9', label: 'Process view', value: viewName, hint: 'process panel columns' },
      { section: `${danger}Developer / high-risk${reset}` },
      {
        key: 'd',
        label: 'Enable developer settings',
        value: onOff(devOn),
        hint: `${warning}${DEVELOPER_CAUTION.summary}${reset} — two passwords required`,
      },
      ...(devOn ? [
        {
          key: 'c',
          label: 'Sudo cache duration',
          value: getSudoCachePreset(this._sessionAuthPolicy?.sudoCachePresetId || '15s').label,
          hint: '15s (yellow) · 30s (orange) · 45s/1m (red) — resets to 15s on exit',
        },
        {
          key: 'w',
          label: 'App-wide sudo cache',
          value: onOff(this._sessionAuthPolicy?.sudoCacheScope === 'app-wide'),
          hint: 'Default per-tab; app-wide needs 2 passwords; 45s/1m grayed out',
        },
      ] : []),
      { section: 'Configuration' },
      { key: 'e', label: 'Export configuration', value: '', hint: 'JSON, YAML or Markdown' },
      { key: 'm', label: 'Import configuration', value: '', hint: 'from a JSON or YAML export' },
      { section: 'Maintenance' },
      { key: '0', label: 'Reset all to defaults', value: '', hint: 'theme, density, monitor settings' },
    ];
  },

  async applySettingsChoice(choice) {
    return applySettingsChoiceImpl(this, choice);
  },

  async resetSettingsToDefaults() {
    const confirm = (await this.ask(`${this.theme.warning}Reset every preference to defaults? [y/N]: ${this.theme.reset}`)).toLowerCase();
    if (confirm !== 'y' && confirm !== 'yes') return { changed: false };
    this.setScreenReaderMode(false);
    this.setTheme('dark');
    this.setDensity('detailed');
    this.liveRedraw = false;
    this.applyLiveRedrawState();
    this.monitorAutoRedraw = true;
    this.monitorRefreshRateMs = 1000;
    this.setMonitorStyle(STYLE_IDS[0]);
    this.monitorBold = true;
    this.monitorUnderline = false;
    this.monitorLayout = DEFAULT_LAYOUT;
    this.monitorLegend = DEFAULT_LEGEND;
    this.processView = PROCESS_VIEW_IDS.includes(DEFAULT_PROCESS_VIEW) ? DEFAULT_PROCESS_VIEW : PROCESS_VIEW_IDS[0];
    return { changed: true, message: 'All preferences reset to defaults' };
  },

  async showSettings() {
    await runSettingsLoop(this);
  }
};
