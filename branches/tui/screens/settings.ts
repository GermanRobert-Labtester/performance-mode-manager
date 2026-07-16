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

export const showSettingsMixin = {
  settingsRows() {
    const { dim, reset, success, primary } = this.theme;
    const onOff = value => (value ? `${success}ON${reset}` : `${dim}off${reset}`);
    const layoutName = MONITOR_LAYOUTS.find(l => l.id === this.monitorLayout)?.name ?? this.monitorLayout;
    const viewName = PROCESS_VIEWS.find(v => v.id === this.processView)?.label ?? this.processView;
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
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}⚙ Settings${reset}`);
      console.log(`${dim}Everything persists to your TUI config as soon as you change it.${reset}\n`);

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
