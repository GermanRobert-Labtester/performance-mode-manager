#!/usr/bin/env -S tsx
// Terminal UI Performance Mode Manager
import tuning from '../shared/tuning/tuning-service.js';
import { warn as logWarn } from '../shared/log.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import {
  MONITOR_FIELD_IDS, DEFAULT_LAYOUT, DEFAULT_LEGEND
} from '../shared/monitor-config.js';
import { STYLE_IDS, getStyle } from '../shared/monitor-styles.js';
import { THEMES, ProgressBar } from './themes.js';
import { PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW } from '../shared/process-views.js';
import { disableMouse } from './monitor-input.js';
import { ACTIONS } from '../shared/ui/action-registry.js';
import { resolveBindings } from '../shared/ui/keybindings.js';
import { buildOsc52 } from '../shared/ui/clipboard.js';
import readline from 'readline';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isJsonObject, readJsonFileSync, safeJsonParseObject } from '../shared/safe-json.js';
import {
  CONFIG_FILE, KEYBINDINGS_FILE, BAR_WIDTH
} from './tui-constants.js';
import { applyLoadedConfig } from './tui-config-load.js';
import { buildActionHandlers } from './tui-action-handlers.js';
import { applyScreenReaderMode } from './tui-screen-reader.js';
import {
  drawMonitorScreen as drawMonitorScreenImpl,
  installTerminalResizeWatcher as installResizeWatcherImpl,
} from './tui-monitor-draw.js';
import {
  reportResult as reportResultImpl,
  applyProfile as applyProfileImpl,
  confirmProfileApply as confirmProfileApplyImpl,
} from './tui-profile-actions.js';
import {
  loadData as loadDataImpl,
  shutdown as shutdownImpl,
  saveConfig as saveConfigImpl,
  loadSystemOnStartup,
} from './tui-lifecycle.js';
import {
  menuLoop as menuLoopImpl,
  openPalette as openPaletteImpl,
  handleMenuChoice as handleMenuChoiceImpl,
} from './tui-menu.js';
import { showHelp as showHelpImpl } from './tui-help.js';
import {
  loadUserThemeFiles as loadUserThemeFilesImpl,
  applyDistroAccent as applyDistroAccentImpl,
  applyDetectedBackground as applyDetectedBackgroundImpl,
  setTheme as setThemeImpl,
} from './tui-theme-setup.js';
import { applyCustom as applyCustomImpl } from './tui-custom-apply.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageJsonValue = readJsonFileSync(
  readFileSync,
  path.join(__dirname, '../../package.json'),
  { version: '0.0.0' },
  { label: 'package.json' }
);
const PACKAGE_JSON = {
  version: isJsonObject(packageJsonValue) && typeof packageJsonValue.version === 'string'
    ? packageJsonValue.version
    : '0.0.0',
};

const PROFILE_ORDER = [
  'balanced', 'power-saver', 'performance', 'extreme-power', 'extreme-performance'
];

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
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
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
import { tuiStatsMixin } from './controllers/tui-stats.js';
import { tuiInputMixin } from './controllers/tui-input.js';
import { tuiChromeMixin } from './controllers/tui-chrome.js';
import { pickLayout } from './responsive.js';

// Minimal interface for PerformanceModeTUI to enable incremental typing.
interface IPerformanceModeTUI {
  themeKey: string;
  theme: any;
  accent: string | null;
  hasSavedConfig: boolean;
  themeChosenByUser: boolean;
  density: string;
  progressBar: any;
  stats: { cpu: number; ram: number; gpu: number; power: number; temp: number };
  selectedProfile: string;
  running: boolean;
  services: any[];
  processes: any[];
  customServices: Set<any>;
  customProcesses: Set<any>;
  statsTimer: NodeJS.Timeout | null;
  statsPollInFlight: boolean;
  statsPollStartedAt: number;
  lastStatsError: string | null;
  lastYankText?: string;
  lastMonitorStats?: any;
  monitorContext?: (lineBudget: number) => any;
  legendLines?: (ctx: any, forceCompact: boolean) => string[];
  monitorChrome?: (ctx: any) => { lines: string[]; targets: any[] };
  liveRedraw: boolean;
  liveRedrawTimer: NodeJS.Timeout | null;
  monitorFields: Record<string, boolean>;
  extendedStats: any;
  rl: readline.Interface | null;
  inputQueue: string[];
  pendingAsk: ((value: string) => void) | null;
  stdinExhausted: boolean;
  rlSwapping: boolean;
  lastPrompt: string;
  screenReaderMode: boolean;
  visualThemeKey: string;
  altScreenActive: boolean;
  monitorAutoRedraw: boolean;
  monitorScrollOffset: number;
  monitorMaxScroll: number;
  monitorRefreshRateMs: number;
  monitorStyleId: string;
  monitorPrecision: number;
  monitorBold: boolean;
  monitorUnderline: boolean;
  monitorLayout: string;
  monitorLegend: string;
  monitorFocusIndex: number;
  processView: string;
  clickTargets: any[];
  bindings: any;
  keybindingWarnings: string[];
  appVersion: string;
  atMenuPrompt: boolean;
  paletteRequested: boolean;
  onPaletteHotkey: ((str: string, key: any) => void) | null;
  _actionHandlers: Map<string, () => void> | null;
  terminalLayout: any;
  onMonitorScreen: boolean;
  _resizeHandler: (() => void) | null;
  hasShutDown: boolean;
  detectedBackground?: any;
  developerModeEnabled?: boolean;
  ensureDeveloperSettingsLoaded?: () => Promise<void>;
}

class PerformanceModeTUI implements IPerformanceModeTUI {

  // BLOAT-01: methods provided by tuiStatsMixin / tuiInputMixin / tuiChromeMixin
  declare startStatsLoop: () => void;
  declare pollStats: () => Promise<void>;
  declare applyLiveRedrawState: () => void;
  declare redrawIfIdle: () => void;
  declare sanitizeInput: (value: unknown, opts?: { maxLength?: number }) => string;
  declare attachRl: () => void;
  declare attachPaletteHotkey: () => void;
  declare detachPaletteHotkey: () => void;
  declare detachRlForRawSession: () => void;
  declare ask: (prompt: string) => Promise<string>;
  declare pause: () => Promise<void>;
  declare clear: () => void;
  declare headerLines: () => string[];
  declare printHeader: () => void;
  declare printStats: () => void;
  declare printMenu: () => void;
  declare showLoading: (message?: string) => void;
  declare clearLoading: () => void;
  declare delay: (ms: number) => Promise<void>;
  declare showSuccess: (message: string) => void;
  declare showWarning: (message: string) => void;
  declare showError: (message: string) => void;
  declare themeKey: string;
  declare theme: any;
  declare accent: string | null;
  declare hasSavedConfig: boolean;
  declare themeChosenByUser: boolean;
  declare density: string;
  declare progressBar: any;
  declare stats: { cpu: number; ram: number; gpu: number; power: number; temp: number };
  declare selectedProfile: string;
  declare running: boolean;
  declare services: any[];
  declare processes: any[];
  declare customServices: Set<any>;
  declare customProcesses: Set<any>;
  declare statsTimer: NodeJS.Timeout | null;
  declare statsPollInFlight: boolean;
  declare statsPollStartedAt: number;
  declare lastStatsError: string | null;
  declare lastYankText?: string;
  declare lastMonitorStats?: any;
  declare monitorContext?: (lineBudget: number) => any;
  declare legendLines?: (ctx: any, forceCompact: boolean) => string[];
  declare monitorChrome?: (ctx: any) => { lines: string[]; targets: any[] };
  declare liveRedraw: boolean;
  declare liveRedrawTimer: NodeJS.Timeout | null;
  declare monitorFields: Record<string, boolean>;
  declare extendedStats: any;
  declare rl: readline.Interface | null;
  declare inputQueue: string[];
  declare pendingAsk: ((value: string) => void) | null;
  declare stdinExhausted: boolean;
  declare rlSwapping: boolean;
  declare lastPrompt: string;
  declare screenReaderMode: boolean;
  declare visualThemeKey: string;
  declare altScreenActive: boolean;
  declare monitorAutoRedraw: boolean;
  declare monitorScrollOffset: number;
  declare monitorMaxScroll: number;
  declare monitorRefreshRateMs: number;
  declare monitorStyleId: string;
  declare monitorPrecision: number;
  declare monitorBold: boolean;
  declare monitorUnderline: boolean;
  declare monitorLayout: string;
  declare monitorLegend: string;
  declare monitorFocusIndex: number;
  declare processView: string;
  declare clickTargets: any[];
  declare bindings: any;
  declare keybindingWarnings: string[];
  declare appVersion: string;
  declare atMenuPrompt: boolean;
  declare paletteRequested: boolean;
  declare onPaletteHotkey: ((str: string, key: any) => void) | null;
  declare _actionHandlers: Map<string, () => void> | null;
  declare terminalLayout: any;
  declare onMonitorScreen: boolean;
  declare _resizeHandler: (() => void) | null;
  declare hasShutDown: boolean;
  declare detectedBackground?: any;
  declare developerModeEnabled?: boolean;
  declare ensureDeveloperSettingsLoaded?: () => Promise<void>;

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
    // SEC-01: maximum-safety auth policy on every TUI process start (session-
    // only sudo soft-cache; never inherit an extended window from a prior run).
    sensitiveAuth.resetSessionSafetyDefaults();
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
    await loadSystemOnStartup(this);
    this.reportKeybindingWarnings();
    this.installTerminalResizeWatcher();

    this.attachRl();
    // L-03 / U-03: SIGTERM/SIGHUP/SIGQUIT must also leave alt-screen + mouse capture.
    const graceful = () => this.shutdown();
    process.on('SIGINT', graceful);
    process.on('SIGTERM', graceful);
    process.on('SIGHUP', graceful);
    process.on('SIGQUIT', graceful);
    process.on('exit', () => {
      // Best-effort: if shutdown() did not run, still restore the terminal.
      try {
        if (this.altScreenActive) process.stdout.write(ALT_SCREEN_EXIT);
      } catch { /* ignore */ }
      try {
        disableMouse();
      } catch { /* ignore */ }
    });

    this.startStatsLoop();
    this.applyLiveRedrawState();
    await this.menuLoop();
    this.shutdown();
  }

  // Merge ~/.config/performance-mode-manager/themes/*.json into the roster.
  // A broken file warns and is skipped; it never costs the user the themes
  // that are fine.
  async loadUserThemeFiles() {
    await loadUserThemeFilesImpl(this);
  }

  // Tint the default theme with the running distro's brand colour, on first
  // run only. A branded default the user cannot escape is worse than no
  // branding, so anything that counts as a choice — a saved config, an
  // explicit theme — turns this off for good.
  async applyDistroAccent() {
    await applyDistroAccentImpl(this);
  }

  // Pick a readable default palette by asking the terminal what colour it
  // is. Only ever a *default*: a theme the user picked wins, and so does a
  // terminal that declines to answer (which is most of them).
  async applyDetectedBackground() {
    await applyDetectedBackgroundImpl(this);
  }

  // --- Persistence -----------------------------------------------------------

  async loadConfig() {
    try {
      const raw = await fs.readFile(CONFIG_FILE, 'utf8');
      const config = safeJsonParseObject(raw, null, { label: 'tui-config.json' });
      if (!config) return;
      applyLoadedConfig(this, config);
    } catch (e) {
      // ENOENT is the normal first-run case: stay silent.
      // Anything else (corrupt JSON, permission error) is worth a debug note.
      if (e?.code !== 'ENOENT') {
        logWarn('[config] loadConfig encountered an error; using defaults:', e?.message ?? e);
      }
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
    await saveConfigImpl(this);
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
    return setThemeImpl(this, key);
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
    applyScreenReaderMode(this, enabled, { manageScreen }, logWarn);
  }

  // --- Data ------------------------------------------------------------------

  async loadData() {
    await loadDataImpl(this);
  }

  // BLOAT-01: startStatsLoop/pollStats → controllers/tui-stats.ts

  shutdown() {
    shutdownImpl(this);
  }

  // BLOAT-01: live redraw → controllers/tui-stats.ts

    // BLOAT-01: clear/header/stats/menu → controllers/tui-chrome.ts

    // BLOAT-01: sanitizeInput/ask/rl → controllers/tui-input.ts

    // BLOAT-01: showLoading/feedback → controllers/tui-chrome.ts

    // --- Help System -------------------------------------------------------------

  // Help is rendered from the action registry rather than a hand-written list.
  // The previous version restated every key in prose, which meant adding a screen
  // required editing printMenu(), this function AND the key handler — and any
  // miss showed up as a documented key that did nothing.
  showHelp(scope = 'menu') {
    showHelpImpl(this, scope);
  }

  // --- Main loop -------------------------------------------------------------

  async menuLoop() {
    await menuLoopImpl(this);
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
    this._actionHandlers = buildActionHandlers(this, PROFILE_ORDER);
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
    await openPaletteImpl(this);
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
    await handleMenuChoiceImpl(this, choice);
  }

  // --- Actions ---------------------------------------------------------------

  // applyProfile returns { success, warnings[] } on partial failure and only
  // sets `error` when it throws outright — report both.
  reportResult(result, successMessage) {
    reportResultImpl(this, result, successMessage);
  }

  async confirmProfileApply(profileKey) {
    return confirmProfileApplyImpl(this, profileKey);
  }

  async applyProfile(profileKey) {
    await applyProfileImpl(this, profileKey);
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
    installResizeWatcherImpl(this);
  }

  drawMonitorScreen(stats) {
    drawMonitorScreenImpl(this, stats);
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
    await applyCustomImpl(this);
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
  tuiStatsMixin,
  tuiInputMixin,
  tuiChromeMixin,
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
