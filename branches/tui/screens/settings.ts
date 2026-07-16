// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI Settings hub: one screen that owns every persisted preference. The main
// menu keeps its d/l/a quick toggles for muscle memory, but this is where the
// full set lives — including the System Monitor defaults that used to be
// reachable only from inside the monitor itself.
import {
  MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS, DEFAULT_LAYOUT, DEFAULT_LEGEND, nextIn
} from '../../shared/monitor-config.js';
import { STYLE_IDS, getStyle } from '../../shared/monitor-styles.js';
import { PROCESS_VIEWS, PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW, nextProcessView } from '../../shared/process-views.js';
import { REFRESH_RATES_MS } from '../tui-constants.js';
import {
  loadDeveloperSettings,
  saveDeveloperSettings,
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
  getSudoCachePreset,
  authStepsToRaiseCache,
  createSessionAuthPolicy,
} from '../../shared/qol/developer-settings.js';
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';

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
    switch (choice) {
      case '1':
        await this.showThemeSettings();
        return { changed: false };
      case '2':
        if (this.screenReaderMode) return { blocked: 'Detailed density is required in screen reader mode.' };
        this.setDensity(this.density === 'compact' ? 'detailed' : 'compact');
        return { changed: true, message: `Density set to ${this.density}` };
      case '3':
        if (this.screenReaderMode) return { blocked: 'Live redraw is disabled in screen reader mode.' };
        this.liveRedraw = !this.liveRedraw;
        this.applyLiveRedrawState();
        return { changed: true, message: `Live redraw ${this.liveRedraw ? 'enabled' : 'disabled'}` };
      case '4':
        this.setScreenReaderMode(!this.screenReaderMode);
        return { changed: true, message: `Screen reader mode ${this.screenReaderMode ? 'enabled' : 'disabled'}` };
      case '5':
        this.monitorRefreshRateMs = nextIn(REFRESH_RATES_MS, this.monitorRefreshRateMs);
        return { changed: true, message: `Monitor refresh every ${(this.monitorRefreshRateMs / 1000).toFixed(1)}s` };
      case '6':
        this.setMonitorStyle(nextIn(STYLE_IDS, this.monitorStyleId));
        return { changed: true, message: `Monitor style: ${getStyle(this.monitorStyleId).name}` };
      case '7':
        this.monitorLayout = nextIn(MONITOR_LAYOUT_IDS, this.monitorLayout);
        return {
          changed: true,
          message: `Monitor layout: ${MONITOR_LAYOUTS.find(l => l.id === this.monitorLayout)?.name ?? this.monitorLayout}`
        };
      case '8':
        this.monitorLegend = nextIn(LEGEND_POSITIONS, this.monitorLegend);
        return { changed: true, message: `Legend position: ${this.monitorLegend}` };
      case '9':
        this.processView = nextProcessView(this.processView);
        return {
          changed: true,
          message: `Process view: ${PROCESS_VIEWS.find(v => v.id === this.processView)?.label ?? this.processView}`
        };
      case 'd': {
        const next = !(this.developerModeEnabled === true);
        if (next) {
          console.log(`
${this.theme.danger}${this.theme.bold}${DEVELOPER_CAUTION.summary}${this.theme.reset}`);
          console.log(`${this.theme.warning}${DEVELOPER_CAUTION.detail}${this.theme.reset}`);
          console.log(`${this.theme.dim}Two separate password authentications are required.${this.theme.reset}
`);
          const conf = (await this.ask(`${this.theme.warning}Type YES to enable developer settings: ${this.theme.reset}`)).trim();
          if (conf !== 'YES') return { changed: false, message: 'Developer settings left disabled' };
          const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
          if (!auth.ok) return { blocked: auth.error || 'Two password checks required' };
        }
        await saveDeveloperSettings({ developerModeEnabled: next });
        this.developerModeEnabled = next;
        this._developerSettingsLoaded = true;
        if (!next) {
          this._sessionAuthPolicy = createSessionAuthPolicy();
          sensitiveAuth.resetSessionSafetyDefaults();
        }
        return {
          changed: true,
          message: next
            ? 'Developer settings ENABLED — high-risk features unlocked (your own risk)'
            : 'Developer settings disabled — sudo cache reset to 15s / per-tab',
        };
      }
      case 'c': {
        if (!this.developerModeEnabled) return { blocked: 'Enable developer settings first' };
        const order = ['15s', '30s', '45s', '60s'];
        const cur = this._sessionAuthPolicy?.sudoCachePresetId || '15s';
        const idx = order.indexOf(cur);
        const nextId = order[(idx + 1) % order.length];
        if (this._sessionAuthPolicy?.sudoCacheScope === 'app-wide' && (nextId === '45s' || nextId === '60s')) {
          return { blocked: '45s and 1m cannot be used application-wide — switch to per-tab first' };
        }
        const preset = getSudoCachePreset(nextId);
        if (preset.dangerLevel >= 2) {
          console.log(`\n${this.theme.danger}${preset.note}${this.theme.reset}\n`);
          const conf = (await this.ask(`${this.theme.warning}Type YES to set cache to ${preset.label}: ${this.theme.reset}`)).trim();
          if (conf !== 'YES') return { changed: false };
        }
        const steps = authStepsToRaiseCache(cur, nextId);
        if (steps > 0) {
          const auth = await sensitiveAuth.authenticateForceSteps(steps, { tabId: 'settings' });
          if (!auth.ok) return { blocked: auth.error || 'Password checks required' };
        }
        this._sessionAuthPolicy.sudoCachePresetId = nextId;
        sensitiveAuth.setAuthPolicy({ cacheMs: preset.ms, scope: this._sessionAuthPolicy.sudoCacheScope });
        sensitiveAuth.clearAuthCache();
        return { changed: true, message: `Sudo cache: ${preset.label} (${preset.color})` };
      }
      case 'w': {
        if (!this.developerModeEnabled) return { blocked: 'Enable developer settings first' };
        const enable = this._sessionAuthPolicy?.sudoCacheScope !== 'app-wide';
        if (enable) {
          console.log(`\n${this.theme.warning}${APP_WIDE_CAUTION.detail}${this.theme.reset}\n`);
          const conf = (await this.ask(`${this.theme.warning}Type YES for app-wide cache (2 passwords): ${this.theme.reset}`)).trim();
          if (conf !== 'YES') return { changed: false };
          const auth = await sensitiveAuth.authenticateForceSteps(2, { tabId: 'settings' });
          if (!auth.ok) return { blocked: auth.error || 'Two passwords required' };
          // clamp high durations
          if (['45s', '60s'].includes(this._sessionAuthPolicy.sudoCachePresetId)) {
            this._sessionAuthPolicy.sudoCachePresetId = '15s';
          }
          this._sessionAuthPolicy.sudoCacheScope = 'app-wide';
        } else {
          this._sessionAuthPolicy.sudoCacheScope = 'per-tab';
        }
        const preset = getSudoCachePreset(this._sessionAuthPolicy.sudoCachePresetId);
        sensitiveAuth.setAuthPolicy({
          cacheMs: preset.ms,
          scope: this._sessionAuthPolicy.sudoCacheScope,
        });
        sensitiveAuth.clearAuthCache();
        return {
          changed: true,
          message: enable
            ? 'App-wide sudo cache ON (15s/30s only)'
            : 'Per-tab sudo cache restored (safer default)',
        };
      }
      case 'e':
        return this.exportConfiguration();
      case 'm':
        return this.importConfiguration();
      case '0':
        return this.resetSettingsToDefaults();
      default:
        return null;
    }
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
    await this.ensureDeveloperSettingsLoaded();
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;

      console.log(`${bold}⚙ Settings${reset}`);
      console.log(`${dim}Everything persists to your TUI config as soon as you change it.${reset}`);
      if (this.developerModeEnabled) {
        console.log(`${warning}Developer settings are ON — high-risk features unlocked.${reset}`);
      }
      console.log('');

      for (const row of this.settingsRows()) {
        if (row.section) {
          console.log(`${bold}${row.section}${reset}`);
          continue;
        }
        const label = row.label.padEnd(22);
        const value = row.value ? `${row.value}  ` : '';
        console.log(`  ${dim}${row.key}.${reset} ${label} ${value}${dim}${row.hint}${reset}`);
      }

      console.log(`\n${dim}Commands: <number> change · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      const result = await this.applySettingsChoice(answer);
      if (result === null) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (result.blocked) {
        this.showWarning(result.blocked);
        await this.delay(1000);
        continue;
      }
      if (result.changed) {
        await this.saveConfig();
        if (result.message) {
          this.showSuccess(result.message);
          await this.delay(700);
        }
      }
    }
  }
};
