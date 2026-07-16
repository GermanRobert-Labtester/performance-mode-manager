#!/usr/bin/env -S tsx
// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally

// Terminal UI Performance Mode Manager
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import { recovery } from '../shared/error-recovery.js';
import { warn as logWarn } from '../shared/log.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { PROFILES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { riskLevelFor, formatRiskLabel, riskTuiToken } from '../shared/ui/risk-levels.js';
import {
  MONITOR_FIELD_IDS, MONITOR_LAYOUT_IDS, DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND
} from '../shared/monitor-config.js';
import { STYLE_IDS, getStyle } from '../shared/monitor-styles.js';
import { PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW } from '../shared/process-views.js';
import { THEMES, THEME_KEYS, registerUserThemes, withAccent, ProgressBar, formatTemp } from './themes.js';
import { queryTerminalBackground } from './detect-background.js';
import { loadUserThemes, resolveStartupAccent } from '../shared/ui/theme-loader.js';
import { joinHorizontal, padTo } from './monitor-render.js';
import { buildFieldBlocks } from './monitor-fields.js';
import { renderLayout, layoutOverhead } from './monitor-layouts.js';
import { disableMouse } from './monitor-input.js';
import {
  openCommandPalette, runCommandPrompt, renderHelpOverlay, renderHints
} from './command-palette.js';
import { ACTIONS } from '../shared/ui/action-registry.js';
import { getDefaultSearchIndex } from '../shared/ui/search-providers.js';
import { resolveBindings, parseKeySpec, matchBinding } from '../shared/ui/keybindings.js';
import { buildOsc52 } from '../shared/ui/clipboard.js';
import readline from 'readline';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonFileSync, safeJsonParseObject } from '../shared/safe-json.js';
import {
  CONFIG_DIR, CONFIG_FILE, KEYBINDINGS_FILE, USER_THEMES_DIR, BAR_WIDTH, REFRESH_RATES_MS, PRECISION_STEPS
} from './tui-constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON = readJsonFileSync(
  readFileSync,
  path.join(__dirname, '../../package.json'),
  { version: '0.0.0' },
  { label: 'package.json' }
);

const STATS_INTERVAL_MS = 2000;
const MAX_ERROR_MESSAGE_LENGTH = 500;

function formatFailureMessage(failures, maxLength = MAX_ERROR_MESSAGE_LENGTH) {
  const joined = failures.join('; ');
  if (joined.length <= maxLength) return joined;
  return `${joined.slice(0, maxLength - 1)}…`;
}
const LIVE_REDRAW_INTERVAL_MS = 1500;
const PROFILE_ORDER = [
  'balanced', 'power-saver', 'performance', 'extreme-power', 'extreme-performance'
];

const SIDE_LEGEND_WIDTH = 20;

// Alternate screen buffer: same escape sequence vim/htop/less use so the
// shell's scrollback and prompt are untouched and reappear on exit instead
// of being scrolled away by repeated console.clear() calls.
const ALT_SCREEN_ENTER = '\x1b[?1049h';
const ALT_SCREEN_EXIT = '\x1b[?1049l';

import { showServicesMixin } from './screens/services.js';
import { showProcessesMixin } from './screens/processes.js';
import { showThemeSettingsMixin } from './screens/themesettings.js';
import { showSystemMonitorMixin } from './screens/systemmonitor.js';
import { showDiagnosticsMixin } from './screens/diagnostics.js';
import { showTimelineMixin } from './screens/timeline.js';
import { showPowerMixin } from './screens/power.js';
import { showIntelligenceMixin } from './screens/intelligence.js';
import { showStabilityMixin } from './screens/stability.js';
import { showPsiMixin } from './screens/psi.js';
import { showHealthMixin } from './screens/health.js';
import { showAdvancedMixin } from './screens/advanced.js';
import { showGovernanceMixin } from './screens/governance.js';
import { showFirmwareMixin } from './screens/firmware.js';
import { showSystemOpsMixin } from './screens/systemops.js';
import { showAmdMixin } from './screens/amd.js';
import { showKernelParamsMixin } from './screens/kernelparams.js';
import { showDependenciesMixin } from './screens/dependencies.js';
import { showCustomModeMixin } from './screens/custommode.js';
import { showSettingsMixin } from './screens/settings.js';
import { isDeveloperFeatureAllowed } from '../shared/qol/developer-settings.js';
import { showConfigPortabilityMixin } from './screens/config-portability.js';
import { showCodexMixin } from './screens/codex.js';
import { showLinuxDeepMixin } from './screens/linux-deep.js';
import { showLinuxV3Mixin } from './screens/linux-v3.js';
import { showLinuxV4Mixin } from './screens/linux-v4.js';
import { showLinuxV5Mixin } from './screens/linux-v5.js';
import { showLinuxV6Mixin } from './screens/linux-v6.js';
import { showLinuxV7Mixin } from './screens/linux-v7.js';
import { showMemoryMixin } from './screens/memory.js';
import { showSecurityMixin } from './screens/security.js';
import { showQolStackMixin } from './screens/qol-stack.js';
import { showOptimizationLoopMixin } from './screens/optimization-loop.js';
import { showBenchmarkingMixin } from './screens/benchmarking.js';
import { showSafetyMixin } from './screens/safety.js';
import { showAutomationMixin } from './screens/automation.js';
import safetyService from '../shared/safety/safety-service.js';
import profilesAutomationService from '../shared/profiles-automation/profiles-automation-service.js';
import { scheduleDeferredVerificationsOnStartup } from '../shared/verification/startup-deferred.js';
import { pickLayout, resolveMonitorLayout } from './responsive.js';
import { debounce } from '../shared/perf/async.js';

class PerformanceModeTUI {
  constructor() {
    this.themeKey = 'dark';
    this.theme = THEMES[this.themeKey];
    // Startup theming state. `accent` is the distro brand colour, applied to
    // the default theme on a first run only; the two flags below are what
    // "first run" and "the user has an opinion" mean in practice.
    this.accent = null;
    this.hasSavedConfig = false;
    this.themeChosenByUser = false;
    this.density = 'detailed';
    this.progressBar = new ProgressBar(BAR_WIDTH.detailed, this.theme);
    this.stats = { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0 };
    this.selectedProfile = tuning.getCurrentProfileKey() || 'none';
    this.running = true;
    this.services = [];
    this.processes = [];
    this.customServices = new Set();
    this.customProcesses = new Set();
    this.statsTimer = null;
    this.statsPollInFlight = false;
    this.lastStatsError = null;
    this.liveRedraw = false;
    this.liveRedrawTimer = null;
    this.monitorFields = Object.fromEntries(MONITOR_FIELD_IDS.map(id => [id, false]));
    this.extendedStats = null;
    this.rl = null;
    // Line-queue input: readline can emit several buffered lines in one tick
    // (piped input, fast type-ahead); anything not consumed by a pending ask
    // waits here instead of being dropped.
    this.inputQueue = [];
    this.pendingAsk = null;
    this.stdinExhausted = false;
    this.rlSwapping = false;
    this.lastPrompt = '';
    this.screenReaderMode = false;
    this.visualThemeKey = 'dark';
    this.altScreenActive = false;

    // System Monitor settings. These are local to the monitor and deliberately
    // do not touch the global theme — the style picks glyphs, weights and (on a
    // dark theme) an accent, while the global theme still owns the palette.
    this.monitorAutoRedraw = true;
    this.monitorScrollOffset = 0;
    this.monitorMaxScroll = 0;
    this.monitorRefreshRateMs = 1000;
    this.monitorStyleId = STYLE_IDS[0];
    this.monitorPrecision = getStyle(this.monitorStyleId).precision;
    this.monitorBold = true;
    this.monitorUnderline = false;
    this.monitorLayout = DEFAULT_LAYOUT;
    this.monitorLegend = DEFAULT_LEGEND;
    this.monitorFocusIndex = 0;
    this.processView = DEFAULT_PROCESS_VIEW;
    this.clickTargets = [];

    // Command layer. Bindings start at the registry defaults so the app is fully
    // usable before (and if) the user's keybindings.json is ever read.
    this.bindings = resolveBindings(null, ACTIONS).bindings;
    this.keybindingWarnings = [];
    // Exposed on the instance so screen mixins (which cannot see this module's
    // scope) can stamp exports with the version that produced them.
    this.appVersion = PACKAGE_JSON.version || '0.0.0';
    this.atMenuPrompt = false;
    this.paletteRequested = false;
    this.onPaletteHotkey = null;
    this._actionHandlers = null;
    this.terminalLayout = pickLayout();
    this.onMonitorScreen = false;
    this._resizeHandler = null;
  }

  async init() {
    // Before loadConfig: a theme saved in the config may be a user theme,
    // and it has to exist in the roster before that config can select it.
    await this.loadUserThemeFiles();
    await this.loadConfig();
    await this.applyDetectedBackground();
    await this.applyDistroAccent();
    await this.loadKeybindings();
    if (!this.screenReaderMode) {
      process.stdout.write(ALT_SCREEN_ENTER);
      this.altScreenActive = true;
    }
    this.clear();
    this.printHeader();
    
    this.showLoading('Loading system data');
    try {
      await this.loadData();
      this.clearLoading();
      this.showSuccess('System data loaded');
      scheduleDeferredVerificationsOnStartup({
        notify: payload => {
          if (payload.regression) {
            this.showWarning(`Post-reboot verification failed: ${payload.actionId}`);
          }
        },
      });
      const recovery = await safetyService.startup();
      if (recovery?.recovered > 0) {
        this.showWarning(`Recovered ${recovery.recovered} interrupted safety transaction(s)`);
      }
      await profilesAutomationService.startup();
    } catch (error) {
      this.clearLoading();
      this.showError(`Failed to load system data: ${error.message}`);
    }
    this.reportKeybindingWarnings();
    this.installTerminalResizeWatcher();

    this.attachRl();
    process.on('SIGINT', () => this.shutdown());

    this.startStatsLoop();
    this.applyLiveRedrawState();
    await this.menuLoop();
    this.shutdown();
  }

  // Merge ~/.config/performance-mode-manager/themes/*.json into the roster.
  // A broken file warns and is skipped; it never costs the user the themes
  // that are fine.
  async loadUserThemeFiles() {
    const palettes = await loadUserThemes({
      fsPromises: fs,
      directory: USER_THEMES_DIR,
      reservedKeys: THEME_KEYS,
      logWarn: message => this.keybindingWarnings.push(message)
    });
    registerUserThemes(palettes);
  }

  // Tint the default theme with the running distro's brand colour, on first
  // run only. A branded default the user cannot escape is worse than no
  // branding, so anything that counts as a choice — a saved config, an
  // explicit theme — turns this off for good.
  async applyDistroAccent() {
    if (this.themeChosenByUser) return;
    let osRelease = null;
    try {
      osRelease = await fs.readFile('/etc/os-release', 'utf8');
    } catch {
      // Not every Linux ships one, and no distro is not an error.
      return;
    }
    const accent = resolveStartupAccent({
      osRelease,
      hasSavedConfig: this.hasSavedConfig,
      themeChosenByUser: this.themeChosenByUser
    });
    if (!accent) return;
    this.accent = accent;
    this.setTheme(this.themeKey);
  }

  // Pick a readable default palette by asking the terminal what colour it
  // is. Only ever a *default*: a theme the user picked wins, and so does a
  // terminal that declines to answer (which is most of them).
  async applyDetectedBackground() {
    if (this.themeChosenByUser) return;
    // The notice goes to the gated log rather than the screen: most
    // terminals never answer OSC 11, so surfacing the fallback in the UI
    // would warn nearly every user about nothing. PMM_DEBUG=1 brings it back
    // when someone asks why their theme is dark.
    const result = await queryTerminalBackground({ logNotice: message => logWarn('[theme]', message) });
    this.detectedBackground = result;
    // Only a real answer moves anything, and only towards light: 'dark' is
    // already the constructor's default, so there is nothing to do for it.
    if (result.source !== 'osc11' || result.dark) return;
    this.setTheme('light');
    this.visualThemeKey = 'light';
  }

  // --- Persistence -----------------------------------------------------------

  async loadConfig() {
    try {
      const raw = await fs.readFile(CONFIG_FILE, 'utf8');
      const config = safeJsonParseObject(raw, null, { label: 'tui-config.json' });
      if (!config) return;
      // A readable config means this is not a first run, which is what turns
      // the distro accent off.
      this.hasSavedConfig = true;
      if (config.theme && THEMES[config.theme]) {
        this.setTheme(config.theme);
        // A saved theme is a decision the user made; background detection
        // must not second-guess it on later runs.
        this.themeChosenByUser = true;
        if (config.theme !== 'no-color') this.visualThemeKey = config.theme;
      }
      if (config.visualTheme && THEMES[config.visualTheme] && config.visualTheme !== 'no-color') {
        this.visualThemeKey = config.visualTheme;
      }
      if (config.density === 'compact' || config.density === 'detailed') {
        this.setDensity(config.density);
      }
      if (typeof config.liveRedraw === 'boolean') {
        this.liveRedraw = config.liveRedraw;
      }
      if (config.monitorFields && typeof config.monitorFields === 'object') {
        for (const field of MONITOR_FIELD_IDS) {
          this.monitorFields[field] = !!config.monitorFields[field];
        }
      }
      if (typeof config.monitorAutoRedraw === 'boolean') {
        this.monitorAutoRedraw = config.monitorAutoRedraw;
      }
      if (REFRESH_RATES_MS.includes(config.monitorRefreshRateMs)) {
        this.monitorRefreshRateMs = config.monitorRefreshRateMs;
      }
      if (STYLE_IDS.includes(config.monitorStyle)) {
        this.setMonitorStyle(config.monitorStyle);
      }
      // Read precision after the style, since setting a style resets it to that
      // style's default and would otherwise clobber the saved override.
      if (Number.isInteger(config.monitorPrecision)
        && config.monitorPrecision >= 0 && config.monitorPrecision < PRECISION_STEPS) {
        this.monitorPrecision = config.monitorPrecision;
      }
      if (typeof config.monitorBold === 'boolean') this.monitorBold = config.monitorBold;
      if (typeof config.monitorUnderline === 'boolean') this.monitorUnderline = config.monitorUnderline;
      if (MONITOR_LAYOUT_IDS.includes(config.monitorLayout)) {
        this.monitorLayout = config.monitorLayout;
      }
      if (LEGEND_POSITIONS.includes(config.monitorLegend)) {
        this.monitorLegend = config.monitorLegend;
      }
      if (PROCESS_VIEW_IDS.includes(config.processView)) {
        this.processView = config.processView;
      }
      if (typeof config.screenReaderMode === 'boolean') {
        this.setScreenReaderMode(config.screenReaderMode, { manageScreen: false });
      }
    } catch (e) {
      // No config yet (or it's corrupt) — the defaults are fine.
    }
  }

  // Keybinding overrides are optional and never fatal: a missing file is the
  // normal case, and a broken one warns and falls back to defaults rather than
  // leaving the user with an app they cannot drive.
  async loadKeybindings() {
    let raw;
    try {
      raw = await fs.readFile(KEYBINDINGS_FILE, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        logWarn(`Could not read keybindings.json: ${error.message}`);
      }
      return;
    }

    const config = safeJsonParseObject(raw, null, { label: 'keybindings.json' });
    if (!config) {
      this.keybindingWarnings = ['keybindings.json is not valid JSON; using default keys.'];
      return;
    }

    const { bindings, warnings } = resolveBindings(config, ACTIONS);
    this.bindings = bindings;
    this.keybindingWarnings = warnings;
  }

  // Surfaced once at startup: a silently-ignored keybinding is worse than a
  // noisy one, because the user is left pressing a key that does nothing.
  reportKeybindingWarnings() {
    if (this.keybindingWarnings.length === 0) return;
    const { warning, dim, reset } = this.theme;
    console.log(`${warning}⚠ ${this.keybindingWarnings.length} keybinding issue(s) in keybindings.json:${reset}`);
    this.keybindingWarnings.forEach(text => console.log(`  ${dim}• ${text}${reset}`));
  }

  async saveConfig() {
    try {
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      const payload = JSON.stringify({
        theme: this.themeKey,
        visualTheme: this.visualThemeKey,
        density: this.density,
        liveRedraw: this.liveRedraw,
        monitorFields: this.monitorFields,
        monitorAutoRedraw: this.monitorAutoRedraw,
        monitorRefreshRateMs: this.monitorRefreshRateMs,
        monitorStyle: this.monitorStyleId,
        monitorPrecision: this.monitorPrecision,
        monitorBold: this.monitorBold,
        monitorUnderline: this.monitorUnderline,
        monitorLayout: this.monitorLayout,
        monitorLegend: this.monitorLegend,
        processView: this.processView,
        screenReaderMode: this.screenReaderMode
      }, null, 2);
      // Atomic replace: write temp then rename so a crash mid-write cannot
      // leave a half-parsed config that resets preferences next launch.
      const tempFile = `${CONFIG_FILE}.${process.pid}.tmp`;
      await fs.writeFile(tempFile, payload, 'utf8');
      await fs.rename(tempFile, CONFIG_FILE);
    } catch (e) {
      console.error(`${this.theme.error}❌ Config Save Error${this.theme.reset}: ${e.message}`);
      console.error(`${this.theme.muted}This is not critical - your settings are still active, just not persisted.${this.theme.reset}`);
      try {
        await fs.unlink(`${CONFIG_FILE}.${process.pid}.tmp`);
      } catch {
        // temp may not exist
      }
    }
  }

  // Switching style adopts that style's preferred precision — a style that
  // draws two decimals is making a statement about how it wants to read, and
  // [p] is still there to override it afterwards.
  setMonitorStyle(id) {
    if (!STYLE_IDS.includes(id)) return false;
    this.monitorStyleId = id;
    this.monitorPrecision = getStyle(id).precision;
    return true;
  }

  setTheme(key) {
    if (!THEMES[key]) return false;
    if (this.screenReaderMode && key !== 'no-color') {
      this.visualThemeKey = key;
      return true;
    }
    this.themeKey = key;
    // The distro accent only ever tints a theme the user has not chosen;
    // withAccent returns null for palettes it must not touch (no-color, user
    // themes), in which case the theme stands as built.
    this.theme = (this.accent ? withAccent(key, this.accent) : null) ?? THEMES[key];
    this.progressBar.setTheme(this.theme);
    // Track the latest visual pick so toggling screen-reader mode on and off
    // restores what the user actually chose, not an earlier session's theme.
    if (key !== 'no-color') this.visualThemeKey = key;
    return true;
  }

  setDensity(density) {
    this.density = density;
    this.progressBar.width = BAR_WIDTH[density] ?? BAR_WIDTH.detailed;
  }

  canUseAltScreen() {
    // Screen control sequences need a real TTY that is not dumb.
    return Boolean(process.stdout.isTTY)
      && process.env.TERM !== 'dumb'
      && process.env.NO_COLOR === undefined;
  }

  setScreenReaderMode(enabled, { manageScreen = true } = {}) {
    const next = Boolean(enabled);
    if (next === this.screenReaderMode && this.themeKey === 'no-color') return;
    if (next && this.themeKey !== 'no-color') this.visualThemeKey = this.themeKey;
    this.screenReaderMode = next;
    if (next) {
      this.liveRedraw = false;
      this.setDensity('detailed');
      this.setTheme('no-color');
      this.applyLiveRedrawState();
      if (manageScreen && this.altScreenActive) {
        try {
          process.stdout.write(ALT_SCREEN_EXIT);
        } catch (error) {
          logWarn('Failed to leave alternate screen:', error?.message || error);
        }
        this.altScreenActive = false;
      }
    } else {
      this.setTheme(THEMES[this.visualThemeKey] ? this.visualThemeKey : 'dark');
      if (manageScreen && !this.altScreenActive && this.canUseAltScreen()) {
        try {
          process.stdout.write(ALT_SCREEN_ENTER);
          this.altScreenActive = true;
        } catch (error) {
          logWarn('Failed to enter alternate screen:', error?.message || error);
          this.altScreenActive = false;
        }
      }
    }
  }

  // --- Data ------------------------------------------------------------------

  async loadData() {
    const results = await Promise.allSettled([
      recovery.run('tui-services', () => monitor.getServices(), { retries: 2 }),
      recovery.run('tui-processes', () => monitor.getProcesses(), { retries: 2 }),
      recovery.run('tui-stats', () => monitor.getSystemStats(), { retries: 1, timeoutMs: 4000 })
    ]);
    if (!Array.isArray(results) || results.length < 3) {
      throw new Error('System data load returned an incomplete result set');
    }
    const [services, processes, stats] = results;
    if (services.status === 'fulfilled' && Array.isArray(services.value)) {
      this.services = services.value;
    }
    if (processes.status === 'fulfilled' && Array.isArray(processes.value)) {
      this.processes = processes.value;
    }
    if (stats.status === 'fulfilled' && stats.value && typeof stats.value === 'object') {
      this.stats = stats.value;
      this.lastStatsError = null;
    } else {
      this.lastStatsError = stats.reason?.cause?.message || stats.reason?.message || 'Stats unavailable';
    }

    const criticalFailures = [services, processes]
      .filter(result => result.status === 'rejected')
      .map(result => result.reason?.cause?.message || result.reason?.message || String(result.reason));
    if (criticalFailures.length > 0) {
      throw new Error(formatFailureMessage(criticalFailures));
    }
    if (stats.status === 'rejected') {
      logWarn('Initial stats load failed; continuing with last known sample.', stats.reason);
    }
  }

  startStatsLoop() {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.statsPollStartedAt = 0;
    this.statsPollInFlight = false;
    this.statsTimer = setInterval(() => {
      this.pollStats().catch(error => {
        this.lastStatsError = error?.cause?.message || error?.message || String(error);
      });
    }, STATS_INTERVAL_MS);
    // Don't let the poller hold the event loop open at exit.
    this.statsTimer.unref?.();
  }

  async pollStats() {
    if (this.hasShutDown || !this.running) return;
    // The header stats are only visible at the main menu; screens sample their
    // own data. Skipping the poll inside submenus saves a /proc + exec sweep
    // every 2 s during long sessions in the monitor or a tuning screen.
    if (!this.atMenuPrompt) return;
    if (this.statsPollInFlight) {
      if (this.statsPollStartedAt && Date.now() - this.statsPollStartedAt > STATS_INTERVAL_MS * 2) {
        this.statsPollInFlight = false;
      } else {
        return;
      }
    }
    this.statsPollInFlight = true;
    this.statsPollStartedAt = Date.now();
    try {
      this.stats = await recovery.run('tui-stats', () => monitor.getSystemStats(), { retries: 1, timeoutMs: 4000 });
      this.lastStatsError = null;
    } catch (e) {
      // Preserve the last good sample and make the degraded state visible.
      this.lastStatsError = e.cause?.message || e.message;
    } finally {
      this.statsPollInFlight = false;
      this.statsPollStartedAt = 0;
    }
  }

  shutdown() {
    if (this.hasShutDown) return;
    this.hasShutDown = true;
    safetyService.shutdown();
    profilesAutomationService.shutdown();
    this.running = false;
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.liveRedrawTimer) {
      clearInterval(this.liveRedrawTimer);
      this.liveRedrawTimer = null;
    }
    this.statsPollInFlight = false;
    this.rl?.close();
    // Leave the alternate screen before the goodbye message so it prints on
    // the shell's real buffer (which reappears exactly as it was before launch).
    if (this.altScreenActive) {
      try {
        process.stdout.write(ALT_SCREEN_EXIT);
      } catch {
        // best-effort cleanup
      }
      this.altScreenActive = false;
    }
    disableMouse();
    console.log(`${this.theme.success}Goodbye!${this.theme.reset}`);
  }

  // --- Live redraw -------------------------------------------------------------

  // Manual refresh is the default; this timer only runs when the user opts in
  // via the 'l' menu toggle, and it redraws the whole screen like htop rather
  // than just refreshing the background stats sample.
  applyLiveRedrawState() {
    if (this.liveRedrawTimer) {
      clearInterval(this.liveRedrawTimer);
      this.liveRedrawTimer = null;
    }
    if (!this.liveRedraw || this.screenReaderMode) return;
    this.liveRedrawTimer = setInterval(() => this.redrawIfIdle(), LIVE_REDRAW_INTERVAL_MS);
    this.liveRedrawTimer.unref?.();
  }

  // Only redraw while sitting at the top-level menu prompt — redrawing mid
  // submenu (e.g. custom mode's checklist) would blow away in-progress input.
  redrawIfIdle() {
    if (!this.running || !this.atMenuPrompt) return;
    this.clear();
    this.printHeader();
    this.printStats();
    this.printMenu();
    // Restore the prompt and any half-typed input readline is holding.
    process.stdout.write(this.lastPrompt + (this.rl?.line ?? ''));
  }

  // --- Rendering -------------------------------------------------------------

  clear() {
    if (this.screenReaderMode) {
      console.log('\n---');
      return;
    }
    console.clear();
  }

  // The monitor needs to know exactly how many rows the header occupies to place
  // its clickable regions, so the header is built as lines and printed from them
  // rather than logged as one multi-line template.
  headerLines() {
    const { primary, bold, reset, dim, success, accent } = this.theme;
    const version = PACKAGE_JSON.version || '1.0.0';
    
    if (this.density === 'compact') {
      const profileIndicator = `${accent}${this.selectedProfile.toUpperCase()}${reset}`;
      const themeIndicator = `${dim}${this.theme.name}${reset}`;
      return [`${primary}${bold}⚡ Performance Mode Manager${reset} ${dim}·${reset} ${profileIndicator} ${dim}·${reset} ${themeIndicator} ${dim}· v${version}${reset}`];
    }
    
    // Enhanced header with version and status information
    const profileStatus = `${accent}${this.selectedProfile.toUpperCase()}${reset} ${dim}·${reset} ${this.theme.name}`;
    const activeIndicator = `${success}●${reset} ${dim}Active${reset}`;

    // ANSI-aware padding: padEnd would count escape codes as columns and skew
    // the right border, so measure with padTo instead.
    const innerWidth = 73;
    const border = `${primary}${bold}`;
    const edge = text => `${border}${text}${reset}`;
    const row = content => `${edge('║')}${padTo(content, innerWidth)}${edge('║')}`;
    const box = [
      edge(`╔${'═'.repeat(innerWidth)}╗`),
      row(`    ⚡ Performance Mode Manager — Terminal Edition v${version}  ${activeIndicator}`),
      row(''),
      row(`     🎯 ${bold}Active Profile:${reset} ${profileStatus}`),
      edge(`╚${'═'.repeat(innerWidth)}╝`)
    ];
    return ['', ...box];
  }

  printHeader() {
    this.headerLines().forEach(line => console.log(line));
  }

  printStats() {
    const { bold, dim, reset, accent, primary, warning, success } = this.theme;
    const { cpu, ram, gpu, power, temp } = this.stats;
    if (this.lastStatsError) {
      console.log(`${warning}⚠ Live stats temporarily unavailable; showing the last good sample.${reset}`);
    }

    // Enhanced stats display with better visual hierarchy
    if (this.density === 'compact') {
      console.log(`${bold}📊 CPU${reset} ${this.progressBar.render(cpu, 100, '')} ${dim}${cpu.toFixed(1)}%${reset}`);
      console.log(`${bold}🖥️ RAM${reset} ${this.progressBar.render(ram, 100, '')} ${dim}${ram.toFixed(1)}%${reset}`);
      console.log(`${bold}🎮 GPU${reset} ${this.progressBar.render(gpu, 100, '')} ${dim}${gpu.toFixed(1)}%${reset}`);
      
      const powerText = power > 0 ? `${accent}${power.toFixed(2)}W${reset}` : `${dim}n/a${reset}`;
      const tempText = temp > 0
        ? `${formatTemp(temp)} ${accent}${temp.toFixed(1)}°C${reset}`
        : `${formatTemp(temp)} ${dim}n/a${reset}`;
      
      console.log(`${bold}⚡ PWR${reset}: ${powerText}  ${bold}🌡️ TMP${reset}: ${tempText}`);
    } else {
      console.log(`${primary}╭─────────────────────────────────────────────────────────────────${reset}`);
      console.log(`│ ${bold}📊 SYSTEM STATISTICS${reset}`);
      console.log(`├─────────────────────────────────────────────────────────────────${reset}`);
      
      // CPU with visual indicator
      const cpuStatus = cpu > 80 ? warning : cpu > 60 ? accent : success;
      console.log(`│ ${bold}CPU:${reset}  ${this.progressBar.render(cpu, 100, '')} ${cpuStatus}${cpu.toFixed(1)}%${reset}`);
      
      // RAM with visual indicator  
      const ramStatus = ram > 85 ? warning : ram > 70 ? accent : success;
      console.log(`│ ${bold}RAM:${reset}  ${this.progressBar.render(ram, 100, '')} ${ramStatus}${ram.toFixed(1)}%${reset}`);
      
      // GPU with visual indicator
      const gpuStatus = gpu > 80 ? warning : gpu > 60 ? accent : success;
      console.log(`│ ${bold}GPU:${reset}  ${this.progressBar.render(gpu, 100, '')} ${gpuStatus}${gpu.toFixed(1)}%${reset}`);
      
      console.log(`│`);
      
      // Power and temperature section
      const powerText = power > 0 ? `${accent}${power.toFixed(2)}W${reset}` : `${dim}n/a${reset}`;
      const tempText = temp > 0
        ? `${formatTemp(temp)} ${accent}${temp.toFixed(1)}°C${reset}`
        : `${formatTemp(temp)} ${dim}n/a${reset}`;
      
      console.log(`│ ${bold}Power:${reset} ${powerText.padEnd(20)} ${bold}Temp:${reset} ${tempText}`);
      
      // Status section
      console.log(`│`);
      console.log(`│ ${bold}Active Profile:${reset} ${primary}${this.selectedProfile.toUpperCase()}${reset}`);
      console.log(`│ ${bold}Theme:${reset}          ${primary}${this.theme.name}${reset}`);
      
      const customCount = this.customServices.size + this.customProcesses.size;
      if (customCount > 0) {
        console.log(`│ ${bold}Custom:${reset}        ${warning}${this.customServices.size} services, ${this.customProcesses.size} processes${reset}`);
      }
      
      console.log(`╰─────────────────────────────────────────────────────────────────${reset}`);
    }
  }

  printMenu() {
    const { bold, reset, dim, success, primary } = this.theme;

    // Contextual hints come from the registry, so they follow the user's own
    // keybindings and update themselves when a screen is added.
    const shortcutsLegend = renderHints('menu', this.theme, this.bindings, 4)
      || `${dim}[shortcut + Enter] Select · [0/q] Exit · [?] Help${reset}`;
    
    if (this.density === 'compact') {
      const parts = PROFILE_ORDER.map((key, idx) => {
        const marker = this.selectedProfile === key ? `${success}●${reset}` : `${dim}○${reset}`;
        return `${idx + 1}${marker} ${PROFILES[key].name}`;
      });
      console.log(`\n${bold}${parts.join(`${dim} · ${reset}`)}${reset}`);
      console.log(
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Settings · m Monitor · g Diagnostics · p Power · i Intel · v Gov · y AMD · f Firmware · k Kernel · s Deps · h Health · b Stability · j PSI · t Advanced · u System · ` +
        `d Density · l Live:${this.liveRedraw ? success + 'ON' : dim + 'off'}${reset} · a Screen reader:${this.screenReaderMode ? 'ON' : 'off'} · ` +
        `r Refresh · 0 Exit${reset}`
      );
      console.log(`\n${shortcutsLegend}`);
      return;
    }
    
    // Enhanced detailed menu with better visual hierarchy
    console.log(`\n${primary}╭─────────────────────────────────────────────────────${reset}`);
    console.log(`│ ${bold}🎯 PROFILES${reset} ${shortcutsLegend}`);
    console.log(`├─────────────────────────────────────────────────────${reset}`);
    
    PROFILE_ORDER.forEach((key, idx) => {
      const profile = PROFILES[key];
      const marker = this.selectedProfile === key ? `${success}●${reset}` : `${dim}○${reset}`;
      const activeIndicator = this.selectedProfile === key ? `${primary}← Active${reset}` : '';
      console.log(`│ ${marker} ${idx + 1}. ${profile.icon}  ${bold}${profile.name}${reset} ${dim}— ${profile.description}${reset} ${activeIndicator}`);
    });

    console.log(`│`);
    console.log(`│ ${bold}🔧 TOOLS & SETTINGS${reset}`);
    console.log(`├─────────────────────────────────────────────────────${reset}`);
    console.log(`│  6. ⚙️  ${bold}Custom Mode${reset} ${dim}— pick services/processes${reset}`);
    console.log(`│  7. 📋 ${bold}View Services${reset}`);
    console.log(`│  8. 💻 ${bold}View Processes${reset}`);
    console.log(`│  9. ⚙️  ${bold}Settings${reset} ${dim}— theme gallery, density, monitor defaults${reset}`);
    console.log(`│  m. 🌡️  ${bold}System Monitor${reset} ${dim}— temps, CPU, disk, network...${reset}`);
    console.log(`│  g. 🩺 ${bold}Diagnostics${reset} ${dim}— conflicts, drift, thermal warnings...${reset}`);
    console.log(`│  p. 🔋 ${bold}Power${reset} ${dim}— estimated per-process CPU/GPU power draw${reset}`);
    console.log(`│  i. 🧠 ${bold}Intelligence${reset} ${dim}— zram, PSI, boot diff, I/O schedulers${reset}`);
    console.log(`│  v. ⚖️  ${bold}Governance${reset} ${dim}— impact ranker, cgroups, Flatpak, audit/SELinux${reset}`);
    console.log(`│  y. 🔴 ${bold}AMD${reset} ${dim}— RyzenAdj, amdgpu, P-State, ROCm, AGESA${reset}`);
    console.log(`│  f. 📦 ${bold}Firmware${reset} ${dim}— fwupd/LVFS, policies, OEM, battery${reset}`);
    console.log(`│  k. ⚙️  ${bold}Kernel Params${reset} ${dim}— boot-time parameters via grubby (careful!)${reset}`);
    console.log(`│  s. 🧩 ${bold}Dependencies${reset} ${dim}— external tools: what is missing and what it costs${reset}`);
    console.log(`│  h. 🩹 ${bold}System Health${reset} ${dim}— DNS cache, journal, USB, SMART, packages, dmesg${reset}`);
    console.log(`│  b. 🛡️  ${bold}Stability${reset} ${dim}— watchdog, OOM, scheduler, priorities, C-states${reset}`);
    console.log(`│  j. 📊 ${bold}PSI / Pressure${reset} ${dim}— stall metrics, cgroups, triggers, correlation${reset}`);
    console.log(`│  t. 🔬 ${bold}Advanced Tuning${reset} ${dim}— THP, NUMA, realtime sched, I/O, TCP, modules${reset}`);
    console.log(`│  u. 🛠️  ${bold}System Admin${reset} ${dim}— packages, systemd security, boot/kernel ops${reset}`);
    console.log(`│`);
    console.log(`│ ${bold}⚡ QUICK ACTIONS${reset}`);
    console.log(`├─────────────────────────────────────────────────────${reset}`);
    console.log(`│  d. 📐 ${bold}Density${reset}: ${this.density === 'detailed' ? primary + 'detailed' : dim + 'compact'}${reset} ${dim}— toggle${reset}`);
    console.log(`│  l. 🔴 ${bold}Live Redraw${reset}: ${this.liveRedraw ? success + 'ON' : dim + 'off'}${reset} ${dim}— toggle${reset}`);
    console.log(`│  a. ♿ ${bold}Screen Reader Mode${reset}: ${this.screenReaderMode ? success + 'ON' : dim + 'off'}${reset} ${dim}— linear, no-color output${reset}`);
    console.log(`│  r. 🔄 ${bold}Refresh Data${reset}`);
    console.log(`│`);
    console.log(`├─────────────────────────────────────────────────────${reset}`);
    console.log(`│  0. 🚪 ${bold}Exit${reset}${' '.repeat(40)}q. 🚪 ${bold}Exit${reset}`);
    console.log(`╰─────────────────────────────────────────────────────${reset}`);
    console.log(`${dim}Ctrl+K or : ${reset}${dim}— command palette · ${reset}${dim}? — help${reset}`);
  }

  // --- Input helpers ---------------------------------------------------------

  // Strip control characters and cap length so menu answers cannot smuggle
  // terminal sequences or unbounded payloads into later string interpolation.
  sanitizeInput(value, { maxLength = 200 } = {}) {
    return String(value ?? '')
      // eslint-disable-next-line no-control-regex -- intentional control-char strip
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .trim()
      .slice(0, maxLength);
  }

  // Owns the line-based readline interface. A persistent 'line' listener
  // queues anything typed (or piped) while no prompt is pending — readline
  // delivers buffered chunks as several line events in one tick, and the old
  // question()-based flow silently dropped all but the first.
  attachRl() {
    this.rlSwapping = false;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    this.attachPaletteHotkey();
    this.rl.on('line', line => {
      if (this.pendingAsk) {
        const resolve = this.pendingAsk;
        this.pendingAsk = null;
        resolve(line);
      } else {
        this.inputQueue.push(line);
      }
    });
    this.rl.on('close', () => {
      if (this.rlSwapping) return; // deliberate teardown for a raw-mode session
      this.stdinExhausted = true;
      if (this.pendingAsk && this.inputQueue.length === 0) {
        const resolve = this.pendingAsk;
        this.pendingAsk = null;
        this.running = false;
        resolve('');
      }
    });
  }

  // Ctrl+K at the menu prompt.
  //
  // readline owns stdin here and treats Ctrl+K as "kill line", so the palette
  // cannot simply read the key itself. Rather than build a second input loop
  // (and fight readline for the bytes — the exact problem monitor-input.js was
  // written to solve), this resolves the *pending prompt* with a sentinel. The
  // keystroke then travels the ordinary path through handleMenuChoice, and the
  // palette opens from menuLoop where no ask() is outstanding.
  attachPaletteHotkey() {
    if (!process.stdin.isTTY) return; // piped input has no keypresses to catch
    this.detachPaletteHotkey();
    this.onPaletteHotkey = (_str, key) => {
      if (!key?.ctrl || key.name !== 'k') return;
      if (!this.atMenuPrompt || !this.pendingAsk) return;
      const resolve = this.pendingAsk;
      this.pendingAsk = null;
      this.paletteRequested = true;
      process.stdout.write('\n');
      // Resolve empty: an empty menu answer is already a harmless no-op, so the
      // flag above is what actually carries the request. A string sentinel would
      // be stripped by sanitizeInput and could collide with real typed input.
      resolve('');
    };
    process.stdin.on('keypress', this.onPaletteHotkey);
  }

  detachPaletteHotkey() {
    if (!this.onPaletteHotkey) return;
    process.stdin.removeListener('keypress', this.onPaletteHotkey);
    this.onPaletteHotkey = null;
  }

  // Tear down line input so a raw-mode screen (theme gallery, monitor) can own
  // stdin, without the close being mistaken for end-of-input.
  detachRlForRawSession() {
    this.rlSwapping = true;
    this.detachPaletteHotkey();
    this.rl.close();
  }

  ask(prompt) {
    this.lastPrompt = prompt;
    process.stdout.write(prompt);
    return new Promise(resolve => {
      const finish = value => resolve(this.sanitizeInput(value));
      if (this.inputQueue.length > 0) {
        process.stdout.write('\n');
        finish(this.inputQueue.shift());
        return;
      }
      if (this.stdinExhausted) {
        this.running = false;
        finish('');
        return;
      }
      this.pendingAsk = finish;
    });
  }

  // The old build printed "Press Enter to continue..." and then immediately
  // redrew the menu, so these screens were never actually readable.
  async pause() {
    await this.ask(`\n${this.theme.dim}Press Enter to continue...${this.theme.reset}`);
  }

  // --- Loading & Feedback -------------------------------------------------------

  showLoading(message = 'Loading...') {
    if (this.screenReaderMode) {
      console.log(`${message}...`);
      return;
    }
    const { info, dim, reset } = this.theme;
    process.stdout.write(`${info}⏳ ${message}${dim}...${reset}`);
  }

  clearLoading() {
    // The loading message was written without a newline, so the cursor is
    // still on that line: return to column 0 and clear it in place.
    if (this.screenReaderMode) return;
    process.stdout.write('\r\x1b[2K');
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  showSuccess(message) {
    const { success, reset } = this.theme;
    console.log(`${success}✓ ${message}${reset}`);
  }

  showWarning(message) {
    const { warning, reset } = this.theme;
    console.log(`${warning}⚠ ${message}${reset}`);
  }

  showError(message) {
    const { error, reset } = this.theme;
    console.log(`${error}✗ ${message}${reset}`);
  }

  // --- Help System -------------------------------------------------------------

  // Help is rendered from the action registry rather than a hand-written list.
  // The previous version restated every key in prose, which meant adding a screen
  // required editing printMenu(), this function AND the key handler — and any
  // miss showed up as a documented key that did nothing.
  showHelp(scope = 'menu') {
    this.clear();
    this.printHeader();
    renderHelpOverlay(scope, this.theme, this.bindings).forEach(line => console.log(line));

    const { bold, reset, dim, primary, success, accent, warning } = this.theme;
    console.log(`\n${bold}VISUAL INDICATORS:${reset}`);
    console.log(`  ${success}●${reset} ${dim}—${reset} Currently active selection`);
    console.log(`  ${dim}○${reset} ${dim}—${reset} Available option`);
    console.log(`  ${primary}← Active${reset}   ${dim}—${reset} Currently applied setting`);
    console.log(`\n${bold}STATUS COLORS:${reset}`);
    console.log(`  ${success}Green${reset}          ${dim}—${reset} Normal operation`);
    console.log(`  ${accent}Yellow${reset}         ${dim}—${reset} Moderate usage`);
    console.log(`  ${warning}Orange/Red${reset}    ${dim}—${reset} High usage/warning`);
  }

  // --- Main loop -------------------------------------------------------------

  async menuLoop() {
    while (this.running) {
      this.clear();
      this.printHeader();
      this.printStats();
      this.printMenu();

      this.atMenuPrompt = true;
      const choice = await this.ask(`\n${this.theme.primary}Select option: ${this.theme.reset}`);
      this.atMenuPrompt = false;
      if (!this.running) return;
      try {
        await this.handleMenuChoice(choice);
      } catch (error) {
        // A single misbehaving screen must not take the whole app down.
        this.showError(`That screen hit an error: ${error.message}`);
        await this.pause();
      }
    }
  }

  // The registry says an action exists and which key runs it; this map says what
  // it does. Keeping behaviour here and data in the registry is what lets the
  // palette, the help overlay and the key handler all dispatch through one path
  // — the drift that used to exist between printMenu, showHelp and the switch
  // below is now structurally impossible for anything in this map.

  async guardDeveloperNav(actionId) {
    await this.ensureDeveloperSettingsLoaded?.();
    if (isDeveloperFeatureAllowed({ developerModeEnabled: this.developerModeEnabled }, actionId)) {
      return true;
    }
    this.showWarning('Developer settings are off. Enable them in Settings (9 → d) to use high-risk features.');
    await this.delay(1400);
    return false;
  }

  actionHandlers() {
    if (this._actionHandlers) return this._actionHandlers;
    this._actionHandlers = new Map([
      ['nav.customMode', () => this.showCustomMode()],
      ['nav.services', () => this.showServices()],
      ['nav.processes', () => this.showProcesses()],
      ['nav.settings', () => this.showSettings()],
      ['monitor.open', () => this.showSystemMonitor()],
      ['nav.diagnostics', () => this.showDiagnostics()],
      ['nav.timeline', () => this.showTimeline()],
      ['nav.power', () => this.showPower()],
      ['nav.intelligence', () => this.showIntelligence()],
      ['nav.governance', () => this.showGovernance()],
      ['nav.amd', () => this.showAmd()],
      ['nav.firmware', () => this.showFirmware()],
      ['nav.systemAdmin', () => this.showSystemOps()],
      ['nav.kernelParams', async () => { if (await this.guardDeveloperNav('nav.kernelParams')) return this.showKernelParams(); }],
      ['nav.dependencies', () => this.showDependencies()],
      ['nav.health', () => this.showHealth()],
      ['nav.stability', () => this.showStability()],
      ['nav.memory', () => this.showMemory()],
      ['nav.security', () => this.showSecurity()],
      ['nav.psi', () => this.showPsi()],
      ['nav.advanced', async () => { if (await this.guardDeveloperNav('nav.advanced')) return this.showAdvanced(); }],
      ['nav.codex', async () => { if (await this.guardDeveloperNav('nav.codex')) return this.showCodex(); }],
      ['nav.linuxDeep', async () => { if (await this.guardDeveloperNav('nav.linuxDeep')) return this.showLinuxDeep(); }],
      ['nav.linuxV3', () => this.showLinuxV3()],
      ['nav.linuxV4', async () => { if (await this.guardDeveloperNav('nav.linuxV4')) return this.showLinuxV4(); }],
      ['nav.linuxV5', async () => { if (await this.guardDeveloperNav('nav.linuxV5')) return this.showLinuxV5(); }],
      ['nav.linuxV6', async () => { if (await this.guardDeveloperNav('nav.linuxV6')) return this.showLinuxV6(); }],
      ['nav.linuxV7', async () => { if (await this.guardDeveloperNav('nav.linuxV7')) return this.showLinuxV7(); }],
      ['help.open', async () => { this.showHelp(); await this.pause(); }],
      ['palette.open', () => this.openPalette()],
      ['data.refresh', () => this.refreshData()],
      ['app.quit', () => this.shutdown()],
      ['view.toggleDensity', () => this.toggleDensity()],
      ['view.toggleLiveRedraw', () => this.toggleLiveRedraw()],
      ['view.toggleScreenReader', () => this.toggleScreenReader()],
      ['profile.apply.1', () => this.applyProfile(PROFILE_ORDER[0])],
      ['profile.apply.2', () => this.applyProfile(PROFILE_ORDER[1])],
      ['profile.apply.3', () => this.applyProfile(PROFILE_ORDER[2])],
      ['profile.apply.4', () => this.applyProfile(PROFILE_ORDER[3])],
      ['profile.apply.5', () => this.applyProfile(PROFILE_ORDER[4])],
      ['history.open', () => this.showActionHistory()],
      ['undo.last', () => this.undoLastAction?.() ?? this.showActionHistory()],
      ['redo.last', () => this.redoLastAction?.() ?? this.showActionHistory()],
      ['diff.open', () => this.showSnapshotDiff()],
      ['profile.quickSwitch', () => this.profileQuickSwitch()],
      ['wizard.open', () => this.runFirstRunWizard()],
      ['export.session', () => this.exportSessionReport()],
      ['optimization.measure', () => this.optimizationMeasure()],
      ['optimization.recommend', () => this.optimizationRecommend()],
      ['optimization.preview', () => this.optimizationPreview()],
      ['optimization.apply', () => this.optimizationApply()],
      ['optimization.verify', () => this.optimizationVerify()],
      ['optimization.rollback', () => this.optimizationRollback()],
      ['optimization.history', () => this.optimizationHistory()],
      ['optimization.fullCycle', () => this.optimizationFullCycle()],
      ['optimization.regression', () => this.optimizationRegression()],
      ['optimization.bisect', () => this.optimizationBisect()],
      ['optimization.providers', () => this.optimizationProviders()],
      ['optimization.bootLab', () => this.optimizationBootLab()],
      ['benchmark.quick', () => this.benchmarkQuick()],
      ['benchmark.full', () => this.benchmarkFull()],
      ['benchmark.verify', () => this.benchmarkVerify()],
      ['benchmark.thermalSoak', () => this.benchmarkThermalSoak()],
      ['benchmark.profileAb', () => this.benchmarkProfileAb()],
      ['safety.open', () => this.showSafetyMenu()],
      ['safety.rollback', () => this.safetyRollback()],
      ['safety.simulate', () => this.showSafetyMenu()],
      ['safety.journal', () => this.safetyJournal()],
      ['automation.open', async () => { if (await this.guardDeveloperNav('nav.automation')) return this.showAutomationMenu(); }],
      ['automation.preview', async () => { if (await this.guardDeveloperNav('nav.automation')) return this.showAutomationMenu(); }],
      ['glossary.open', () => this.showGlossary()],
      ['similarity.open', () => this.showHardwareSimilarity()],
      ['playbooks.open', () => this.showRecoveryPlaybooks()],
      ['clipboard.yank', () => this.yankToClipboard?.(this.lastYankText ?? '')],
    ]);
    return this._actionHandlers;
  }

  async runAction(actionId) {
    const handler = this.actionHandlers().get(actionId);
    if (!handler) {
      this.showError(`No handler for action "${actionId}"`);
      await this.delay(1000);
      return;
    }
    await handler();
  }

  // Open the palette, preferring the raw-mode overlay and falling back to the
  // ':' prompt wherever raw mode is unavailable or unwelcome — a pipe, CI, or
  // screen-reader mode.
  async openPalette() {
    const useRawMode = process.stdin.isTTY && !this.screenReaderMode;
    // Global search only rides along on the raw-mode palette: the ':' prompt
    // reads one line and answers once, with nowhere to put results that arrive
    // afterwards. Actions still work there, which is what that path is for.
    const searchIndex = useRawMode ? await getDefaultSearchIndex() : null;
    const actionId = useRawMode
      ? await openCommandPalette(this, 'menu', this.bindings, { searchIndex })
      : await runCommandPrompt(this, 'menu', this.bindings);
    if (!actionId || actionId === 'palette.open') return;
    await this.runAction(actionId);
  }

  // Copy text to the user's clipboard via OSC 52.
  //
  // The terminal performs the copy, not this process, which is what makes yank
  // work over SSH — where there is no local X11/Wayland clipboard to reach.
  // Terminals give no acknowledgement, so the success message says the request
  // was sent rather than claiming the copy definitely happened: some terminals
  // (and tmux without `set -g set-clipboard on`) drop OSC 52 silently.
  yankToClipboard(text) {
    const sequence = buildOsc52(text);
    if (!sequence) {
      this.showWarning('Nothing to copy, or the selection is too large for the clipboard.');
      return false;
    }
    process.stdout.write(sequence);
    this.showSuccess('Copied to clipboard (if your terminal allows OSC 52).');
    return true;
  }

  async refreshData() {
    this.showLoading('Refreshing system data');
    try {
      await this.loadData();
      this.clearLoading();
      this.showSuccess('Data refreshed successfully');
    } catch (error) {
      this.clearLoading();
      this.showError(`Failed to refresh data: ${error.message}`);
    }
    await this.pause();
  }

  async toggleDensity() {
    if (this.screenReaderMode) {
      this.showWarning('Detailed density is required in screen reader mode.');
      await this.pause();
      return;
    }
    this.setDensity(this.density === 'compact' ? 'detailed' : 'compact');
    await this.saveConfig();
  }

  async toggleLiveRedraw() {
    if (this.screenReaderMode) {
      this.showWarning('Live redraw is disabled in screen reader mode.');
      await this.pause();
      return;
    }
    this.liveRedraw = !this.liveRedraw;
    this.applyLiveRedrawState();
    await this.saveConfig();
  }

  async toggleScreenReader() {
    this.setScreenReaderMode(!this.screenReaderMode);
    await this.saveConfig();
    this.showSuccess(`Screen reader mode ${this.screenReaderMode ? 'enabled' : 'disabled'}.`);
    await this.pause();
  }

  async handleMenuChoice(choice) {
    const normalized = choice.toLowerCase();

    // Ctrl+K was pressed at the prompt (see attachPaletteHotkey).
    if (this.paletteRequested) {
      this.paletteRequested = false;
      await this.openPalette();
      return;
    }

    // ':' opens command mode, matching the vocabulary the palette teaches.
    if (choice === ':') {
      const actionId = await runCommandPrompt(this, 'menu', this.bindings);
      if (actionId && actionId !== 'palette.open') await this.runAction(actionId);
      return;
    }

    // Every single-key menu command — profiles, screens, toggles, refresh, quit
    // — now resolves through the binding table, so a keybindings.json override
    // takes effect at the prompt and the registry stays the only key map.
    // Case-insensitively, matching the prompt's long-standing behaviour, but the
    // exact key is tried first so a future Shift-distinguished binding wins.
    if (choice.length === 1) {
      const actionId = matchBinding(parseKeySpec(choice), 'menu', 'tui', this.bindings, ACTIONS)
        ?? matchBinding(parseKeySpec(normalized), 'menu', 'tui', this.bindings, ACTIONS);
      if (actionId) {
        await this.runAction(actionId);
        return;
      }
    }

    if (normalized !== '') {
      this.showError(`Unknown option: ${choice}`);
      await this.delay(1000);
    }
  }

  // --- Actions ---------------------------------------------------------------

  // applyProfile returns { success, warnings[] } on partial failure and only
  // sets `error` when it throws outright — report both.
  reportResult(result, successMessage) {
    const { success, error, reset, warning, dim } = this.theme;
    if (result.success) {
      console.log(`${success}✓ ${successMessage}${reset}`);
      return;
    }
    const issues = (result.warnings?.length ? result.warnings : [result.error]).filter(Boolean);
    if (issues.length === 0) {
      console.log(`${error}✗ Failed for an unknown reason${reset}`);
      return;
    }
    console.log(`${warning}⚠ Applied with ${issues.length} issue(s):${reset}`);
    issues.forEach(issue => console.log(`  ${dim}• ${issue}${reset}`));
  }

  async confirmProfileApply(profileKey) {
    const confirmInfo = PROFILES_REQUIRING_CONFIRMATION[profileKey];
    if (!confirmInfo) return true;

    try {
      const profile = PROFILES[profileKey];
      const { bold, reset, warning, danger, dim } = this.theme;

      // Same wording and same level as the GUI dialog, because both read them
      // from risk-levels.js. The label is text first: it still reads on
      // no-color terminals, where every token below is an empty string.
      const risk = riskLevelFor(profileKey);
      const riskColor = this.theme[riskTuiToken(risk)] ?? '';
      console.log(`\n${riskColor}${bold}${formatRiskLabel(risk)}${reset}`);
      console.log(`${warning}${bold}⚠  ${confirmInfo.title || profile?.name}${reset}`);
      console.log(`${dim}${confirmInfo.summary}${reset}\n`);
      console.log(`${bold}What will happen:${reset}`);
      (confirmInfo.actions ?? []).forEach(action => console.log(`  ${dim}•${reset} ${action}`));
      if (confirmInfo.risks?.length) {
        console.log(`\n${danger}${bold}Please note:${reset}`);
        confirmInfo.risks.forEach(risk => console.log(`  ${danger}•${reset} ${risk}`));
      }
      const answer = String(await this.ask(`\n${warning}Apply ${profile?.name}? [y/N]: ${reset}`) ?? '').toLowerCase();
      return answer === 'y' || answer === 'yes';
    } catch (error) {
      this.showWarning(`Could not confirm profile: ${error.message}`);
      return false;
    }
  }

  async applyProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) return;

    try {
      const confirmed = await this.confirmProfileApply(profileKey);
      if (!confirmed) {
        console.log(`\n${this.theme.dim}Profile application cancelled.${this.theme.reset}`);
        await this.pause();
        return;
      }

      console.log(`\n${this.theme.primary}Applying ${profile.name}...${this.theme.reset}`);
      console.log(`${this.theme.dim}${profile.description}${this.theme.reset}`);

      const result = await tuning.applyProfile(profile, profileKey);
      this.selectedProfile = tuning.getCurrentProfileKey() || 'none';
      this.reportResult(result, `${profile.name} applied successfully`);

      try {
        await this.loadData();
      } catch (error) {
        this.showWarning(`Profile applied, but refresh failed: ${error.message}`);
      }
    } catch (error) {
      this.showWarning(`Failed to apply profile: ${error.message}`);
      console.error('applyProfile failed:', error);
    }
    await this.pause();
  }

  // Extracted: showServices

  // Extracted: showProcesses

  // Extracted: showThemeSettings

  // --- System Monitor --------------------------------------------------------

  // One context per draw: it folds the active style together with the global
  // theme (including the accent fallback that keeps fixed-accent styles legible
  // on light themes) so nothing below has to think about escape codes.
  // Moved monitorContext to systemmonitor.js

  // The process strip is only worth its row when a process list is actually on
  // screen — either its own panel, or the one Split View docks at the bottom.
  // Moved showsProcessPanel to systemmonitor.js

  // Same information in both positions; only the shape changes. That is what
  // keeps all 6 layouts x 2 legend positions consistent without 12 code paths.
  // Moved legendLines to systemmonitor.js

  // Returns the row's text alongside the screen regions each button occupies, so
  // a click can be resolved back to a view without re-deriving the geometry.
  // Moved processButtonRow to systemmonitor.js

  // Moved monitorChrome to systemmonitor.js

  installTerminalResizeWatcher() {
    if (!process.stdout.isTTY || this._resizeHandler) return;
    this._resizeHandler = debounce(() => {
      this.terminalLayout = pickLayout({
        columns: process.stdout.columns,
        rows: process.stdout.rows,
      });
      if (this.onMonitorScreen) {
        const hinted = resolveMonitorLayout(this.terminalLayout, this.monitorLayout);
        if (hinted !== this.monitorLayout) this.monitorLayout = hinted;
        if (this.lastMonitorStats) this.drawMonitorScreen(this.lastMonitorStats);
      }
    }, 150);
    process.stdout.on('resize', this._resizeHandler);
  }

  drawMonitorScreen(stats) {
    const { dim, reset } = this.theme;
    this.lastMonitorStats = stats;
    this.terminalLayout = pickLayout({
      columns: process.stdout.columns,
      rows: process.stdout.rows,
    });
    const columns = this.terminalLayout.columns;
    const anyEnabled = MONITOR_FIELD_IDS.some(id => this.monitorFields[id]);
    if (this.onMonitorScreen) {
      const hinted = resolveMonitorLayout(this.terminalLayout, this.monitorLayout);
      if (hinted !== this.monitorLayout) this.monitorLayout = hinted;
    }

    // Width has to be settled before the context exists: fields size their own
    // internal columns from it, so handing them a stale budget is what produces
    // a second column of CPU cores clipped to "8." instead of "8.2%".
    const sideLegend = this.monitorLegend === 'side' && anyEnabled;
    const legendWidth = sideLegend ? SIDE_LEGEND_WIDTH : 0;
    const contentWidth = Math.max(30, columns - 6 - legendWidth);
    const lineBudget = Math.max(20, contentWidth - layoutOverhead(this.monitorLayout));

    const ctx = this.monitorContext(lineBudget);
    const blocks = buildFieldBlocks(stats, this.monitorFields, ctx, {
      processView: this.processView
    });
    this.monitorFocusIndex = blocks.length > 0
      ? Math.min(this.monitorFocusIndex, blocks.length - 1)
      : 0;

    let content;
    if (!anyEnabled) {
      content = [`${dim}Enable fields with [1]-[9] and [0] to display system diagnostics.${reset}`];
    } else if (!stats) {
      content = [`${dim}Collecting system data...${reset}`];
    } else {
      content = renderLayout(this.monitorLayout, blocks, ctx, {
        width: contentWidth,
        focusIndex: this.monitorFocusIndex
      });
    }

    if (this.monitorLegend === 'top') {
      content = [...this.legendLines(ctx, false), '', ...content];
    }

    const chrome = this.monitorChrome(ctx);
    console.clear();
    chrome.lines.forEach(line => console.log(line));
    this.clickTargets = chrome.targets;

    const rows = this.terminalLayout.rows;
    const visibleHeight = Math.max(5, rows - chrome.lines.length - 2);
    if (this.terminalLayout.warning) {
      console.log(`   ${dim}${this.terminalLayout.warning}${reset}`);
    }
    this.monitorMaxScroll = Math.max(0, content.length - visibleHeight);
    this.monitorScrollOffset = Math.min(this.monitorScrollOffset, this.monitorMaxScroll);

    let visible = content.slice(
      this.monitorScrollOffset,
      this.monitorScrollOffset + visibleHeight
    );

    if (sideLegend) {
      // Joined against the visible slice rather than the whole body, so the field
      // keys stay pinned on screen no matter how far the content has scrolled.
      visible = joinHorizontal(
        [visible.map(line => padTo(line, contentWidth)), this.legendLines(ctx, true)],
        2
      );
    }

    visible.forEach(line => console.log(`   ${line}`));

    if (content.length > visibleHeight) {
      const below = content.length - (this.monitorScrollOffset + visibleHeight);
      console.log(
        `   ${dim}── ↑ ${this.monitorScrollOffset} hidden  │  ${below} hidden ↓ ──${reset}`
      );
    } else {
      console.log(`   ${dim}${'─'.repeat(72)}${reset}`);
    }
  }

  // Extracted: showSystemMonitor

  // --- Diagnostics -------------------------------------------------------------

  // Extracted: showDiagnostics

  // Extracted: showPower

  // Extracted: showIntelligence

  severityPrefix(level) {
    const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
    const { success, warning, error, primary, accent } = this.theme;
    const color = level === 'healthy' ? success
      : level === 'warning' ? warning
        : level === 'critical' ? error
          : level === 'suggestion' ? accent
            : primary;
    return `${color}${meta.prefix}${this.theme.reset}`;
  }

  // Extracted: showStability

  // Extracted: showPsi

  // Extracted: showHealth

  // Extracted: showAdvanced

  // Extracted: showGovernance

  // Extracted: showFirmware

  // Extracted: showSystemOps

  // Extracted: showAmd

  // Extracted: showKernelParams

  // Extracted: showDependencies

  // Extracted: showCustomMode

  toggle(set, value) {
    if (set.has(value)) set.delete(value);
    else set.add(value);
  }

  async applyCustom() {
    if (this.customServices.size === 0 && this.customProcesses.size === 0) {
      console.log(`${this.theme.warning}Nothing selected.${this.theme.reset}`);
      await this.delay(900);
      return;
    }

    console.log(`\n${this.theme.primary}Applying custom configuration...${this.theme.reset}`);
    const result = await tuning.applyProfile({
      services: [...this.customServices],
      processes: [...this.customProcesses],
      settings: {}
    }, 'custom');

    this.selectedProfile = tuning.getCurrentProfileKey() || 'none';
    this.reportResult(result, 'Custom configuration applied');
    try {
      await this.loadData();
    } catch (error) {
      this.showWarning(`Configuration applied, but refresh failed: ${error.message}`);
    }
    await this.pause();
  }

  getTuiFedoraInfo(serviceName) {
    const info = {
      bluetooth: 'BlueZ stack - safe to disable without Bluetooth devices',
      cups: 'Printing system - required for local/network printers',
      'avahi-daemon': 'Zeroconf/mDNS - used for local network service discovery',
      ModemManager: 'Mobile broadband - manages WWAN modems and USB tethering',
      irqbalance: 'IRQ balancing - distributes interrupts across CPU cores',
      thermald: 'Thermal daemon - prevents CPU overheating (Intel)',
      'switcheroo-control': 'Hybrid graphics - manages GPU switching on laptops'
    };
    
    return info[serviceName] || null;
  }
}

// Apply screen mixins before the app is instantiated so every method is on
// the prototype from the first tick, not attached behind init()'s first await.
Object.assign(PerformanceModeTUI.prototype,
  showServicesMixin,
  showProcessesMixin,
  showThemeSettingsMixin,
  showSystemMonitorMixin,
  showDiagnosticsMixin,
  showTimelineMixin,
  showPowerMixin,
  showIntelligenceMixin,
  showStabilityMixin,
  showPsiMixin,
  showHealthMixin,
  showAdvancedMixin,
  showGovernanceMixin,
  showFirmwareMixin,
  showSystemOpsMixin,
  showAmdMixin,
  showKernelParamsMixin,
  showDependenciesMixin,
  showCustomModeMixin,
  showSettingsMixin,
  showConfigPortabilityMixin,
  showCodexMixin,
  showLinuxDeepMixin,
  showLinuxV3Mixin,
  showLinuxV4Mixin,
  showLinuxV5Mixin,
  showLinuxV6Mixin,
  showLinuxV7Mixin,
  showMemoryMixin,
  showSecurityMixin,
  showQolStackMixin,
  showOptimizationLoopMixin,
  showBenchmarkingMixin,
  showSafetyMixin,
  showAutomationMixin
);

const app = new PerformanceModeTUI();
app.init().catch(err => {
  app.shutdown();
  console.error(`${app.theme.error}💥 Fatal Application Error${app.theme.reset}`);
  console.error(`${app.theme.error}Error${app.theme.reset}: ${err.message}`);
  console.error(`${app.theme.muted}The application has terminated unexpectedly.${app.theme.reset}`);
  console.error(`${app.theme.muted}Please restart the application.${app.theme.reset}`);
  process.exit(1);
});
