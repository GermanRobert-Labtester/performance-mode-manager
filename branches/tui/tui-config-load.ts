// loadConfig helpers extracted from tui-app for complexity.
import {
  MONITOR_FIELD_IDS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS
} from '../shared/monitor-config.js';
import { STYLE_IDS } from '../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { isJsonObject, safeJsonParseObject } from '../shared/safe-json.js';
import { THEMES } from './themes.js';
import { REFRESH_RATES_MS, PRECISION_STEPS } from './tui-constants.js';

export function applyLoadedConfig(host, config: Record<string, unknown>): void {
  host.hasSavedConfig = true;

  if (typeof config.theme === 'string' && THEMES[config.theme]) {
    host.setTheme(config.theme);
    // A saved theme is a decision the user made; background detection
    // must not second-guess it on later runs.
    host.themeChosenByUser = true;
    if (config.theme !== 'no-color') host.visualThemeKey = config.theme;
  }
  if (typeof config.visualTheme === 'string'
    && THEMES[config.visualTheme]
    && config.visualTheme !== 'no-color') {
    host.visualThemeKey = config.visualTheme;
  }
  if (config.density === 'compact' || config.density === 'detailed') {
    host.setDensity(config.density);
  }
  if (typeof config.liveRedraw === 'boolean') {
    host.liveRedraw = config.liveRedraw;
  }
  applyMonitorConfig(host, config);
  if (typeof config.screenReaderMode === 'boolean') {
    host.setScreenReaderMode(config.screenReaderMode, { manageScreen: false });
  }
}

function applyMonitorConfig(host, config: Record<string, unknown>): void {
  if (isJsonObject(config.monitorFields)) {
    for (const field of MONITOR_FIELD_IDS) {
      host.monitorFields[field] = !!config.monitorFields[field];
    }
  }
  if (typeof config.monitorAutoRedraw === 'boolean') {
    host.monitorAutoRedraw = config.monitorAutoRedraw;
  }
  if (typeof config.monitorRefreshRateMs === 'number'
    && REFRESH_RATES_MS.includes(config.monitorRefreshRateMs)) {
    host.monitorRefreshRateMs = config.monitorRefreshRateMs;
  }
  if (typeof config.monitorStyle === 'string' && STYLE_IDS.includes(config.monitorStyle)) {
    host.setMonitorStyle(config.monitorStyle);
  }
  // Read precision after the style, since setting a style resets it.
  if (typeof config.monitorPrecision === 'number'
    && Number.isInteger(config.monitorPrecision)
    && config.monitorPrecision >= 0 && config.monitorPrecision < PRECISION_STEPS) {
    host.monitorPrecision = config.monitorPrecision;
  }
  if (typeof config.monitorBold === 'boolean') host.monitorBold = config.monitorBold;
  if (typeof config.monitorUnderline === 'boolean') host.monitorUnderline = config.monitorUnderline;
  if (typeof config.monitorLayout === 'string'
    && MONITOR_LAYOUT_IDS.some(layout => layout === config.monitorLayout)) {
    host.monitorLayout = config.monitorLayout;
  }
  if (typeof config.monitorLegend === 'string'
    && LEGEND_POSITIONS.some(position => position === config.monitorLegend)) {
    host.monitorLegend = config.monitorLegend;
  }
  if (typeof config.processView === 'string'
    && PROCESS_VIEW_IDS.some(view => view === config.processView)) {
    host.processView = config.processView;
  }
}

export { safeJsonParseObject };
