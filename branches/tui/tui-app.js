#!/usr/bin/env node

// Terminal UI Performance Mode Manager
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { applyDiagnosisFix } from '../shared/apply-fix.js';
import { recovery } from '../shared/error-recovery.js';
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { formatBytes } from '../shared/format.js';
import {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT, LEGEND_POSITIONS, DEFAULT_LEGEND, SINGLE_PANEL_LAYOUTS,
  nextIn, prevIn
} from '../shared/monitor-config.js';
import { STYLE_IDS, getStyle, isAccentOverridden } from '../shared/monitor-styles.js';
import {
  PROCESS_VIEWS, PROCESS_VIEW_IDS, DEFAULT_PROCESS_VIEW, nextProcessView
} from '../shared/process-views.js';
import {
  THEMES, THEME_KEYS, ProgressBar, formatTemp,
  formatHeader, formatSubtle, formatWarning, formatSuccess, formatInfo,
  formatServiceName, formatImpact
} from './themes.js';
import { createRenderContext, joinHorizontal, padTo, plainWidth } from './monitor-render.js';
import { buildFieldBlocks } from './monitor-fields.js';
import { renderLayout, layoutOverhead } from './monitor-layouts.js';
import {
  enableMouse, disableMouse, createTerminalInput, hitTest
} from './monitor-input.js';
import readline from 'readline';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonFileSync, safeJsonParseObject } from '../shared/safe-json.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON = readJsonFileSync(
  readFileSync,
  path.join(__dirname, '../../package.json'),
  { version: '0.0.0' },
  { label: 'package.json' }
);

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CONFIG_FILE = path.join(CONFIG_DIR, 'tui-config.json');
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

const BAR_WIDTH = { detailed: 25, compact: 16 };
const REFRESH_RATES_MS = [500, 1000, 2000, 5000];
const PRECISION_STEPS = 3; // 0, 1, or 2 decimal places
const SIDE_LEGEND_WIDTH = 20;

// Alternate screen buffer: same escape sequence vim/htop/less use so the
// shell's scrollback and prompt are untouched and reappear on exit instead
// of being scrolled away by repeated console.clear() calls.
const ALT_SCREEN_ENTER = '\x1b[?1049h';
const ALT_SCREEN_EXIT = '\x1b[?1049l';

class PerformanceModeTUI {
  constructor() {
    this.themeKey = 'dark';
    this.theme = THEMES[this.themeKey];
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
  }

  async init() {
    await this.loadConfig();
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
    } catch (error) {
      this.clearLoading();
      this.showError(`Failed to load system data: ${error.message}`);
    }

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    process.on('SIGINT', () => this.shutdown());

    this.startStatsLoop();
    this.applyLiveRedrawState();
    await this.menuLoop();
    this.shutdown();
  }

  // --- Persistence -----------------------------------------------------------

  async loadConfig() {
    try {
      const raw = await fs.readFile(CONFIG_FILE, 'utf8');
      const config = safeJsonParseObject(raw, null, { label: 'tui-config.json' });
      if (!config) return;
      if (config.theme && THEMES[config.theme]) {
        this.setTheme(config.theme);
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
    this.theme = THEMES[key];
    this.progressBar.setTheme(this.theme);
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
          console.warn('Failed to leave alternate screen:', error?.message || error);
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
          console.warn('Failed to enter alternate screen:', error?.message || error);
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
      console.warn('Initial stats load failed; continuing with last known sample.', stats.reason);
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
    this.rl?.prompt(true);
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
    
    const box = [
      '╔═══════════════════════════════════════════════════════════════════════╗',
      `║    ⚡ Performance Mode Manager - Terminal Edition v${version} ${activeIndicator.padEnd(20)}║`,
      '║                                                                              ║',
      `║     🎯 ${bold}Active Profile:${reset} ${profileStatus.padEnd(50)}║`,
      '╚═══════════════════════════════════════════════════════════════════════╝'
    ];
    return ['', ...box.map(line => `${primary}${bold}${line}${reset}`)];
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
    
    // Add keyboard shortcuts legend
    const shortcutsLegend = `${dim}[shortcut + Enter] Select · [0/q] Exit · [?] Help${reset}`;
    
    if (this.density === 'compact') {
      const parts = PROFILE_ORDER.map((key, idx) => {
        const marker = this.selectedProfile === key ? `${success}●${reset}` : `${dim}○${reset}`;
        return `${idx + 1}${marker} ${PROFILES[key].name}`;
      });
      console.log(`\n${bold}${parts.join(`${dim} · ${reset}`)}${reset}`);
      console.log(
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · ` +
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
    console.log(`│  9. 🎨 ${bold}Theme Settings${reset}`);
    console.log(`│  m. 🌡️  ${bold}System Monitor${reset} ${dim}— temps, CPU, disk, network...${reset}`);
    console.log(`│  g. 🩺 ${bold}Diagnostics${reset} ${dim}— conflicts, drift, thermal warnings...${reset}`);
    console.log(`│`);
    console.log(`│ ${bold}⚡ QUICK ACTIONS${reset}`);
    console.log(`├─────────────────────────────────────────────────────${reset}`);
    console.log(`│  d. 📐 ${bold}Density${reset}: ${this.density === 'detailed' ? primary + 'detailed' : dim + 'compact'}${reset} ${dim}— toggle${reset}`);
    console.log(`│  l. 🔴 ${bold}Live Redraw${reset}: ${this.liveRedraw ? success + 'ON' : dim + 'off'}${reset} ${dim}— toggle${reset}`);
    console.log(`│  a. ♿ ${bold}Screen Reader Mode${reset}: ${this.screenReaderMode ? success + 'ON' : dim + 'off'}${reset} ${dim}— linear, no-color output${reset}`);
    console.log(`│  r. 🔄 ${bold}Refresh Data${reset}`);
    console.log(`│`);
    console.log(`╰─────────────────────────────────────────────────────${reset}`);
    console.log(`│  0. 🚪 ${bold}Exit${reset}${' '.repeat(40)}q. 🚪 ${bold}Exit${reset}`);
    console.log(`╰─────────────────────────────────────────────────────${reset}`);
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

  // readline never invokes the question callback if stdin reaches EOF while a
  // prompt is pending (piped input, or Ctrl+D). Resolve on 'close' too, so the
  // loop unwinds instead of hanging forever.
  ask(prompt) {
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        this.rl.off('close', onClose);
        resolve(this.sanitizeInput(value));
      };
      const onClose = () => {
        this.running = false;
        finish('');
      };

      this.rl.once('close', onClose);
      this.rl.question(prompt, answer => finish(answer));
    });
  }

  // The old build printed "Press Enter to continue..." and then immediately
  // redrew the menu, so these screens were never actually readable.
  async pause() {
    await this.ask(`\n${this.theme.dim}Press Enter to continue...${this.theme.reset}`);
  }

  // --- Loading & Feedback -------------------------------------------------------

  showLoading(message = 'Loading...') {
    const { info, dim, reset } = this.theme;
    process.stdout.write(`${info}⏳ ${message}${dim}...${reset}`);
  }

  clearLoading() {
    // Move cursor up and clear the loading line
    process.stdout.write('\x1b[1A\x1b[2K');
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

  showHelp() {
    const { bold, reset, dim, primary, success, accent, warning } = this.theme;
    
    this.clear();
    this.printHeader();
    
    console.log(`${primary}╭─────────────────────────────────────────────────────────────────${reset}`);
    console.log(`│ ${bold}📖 HELP & KEYBOARD SHORTCUTS${reset}`);
    console.log(`├─────────────────────────────────────────────────────────────────${reset}`);
    
    console.log(`│ ${bold}NAVIGATION:${reset}`);
    console.log(`│   ${dim}Shortcut + Enter${reset} ${dim}—${reset} Select the listed menu command`);
    console.log(`│   ${dim}Enter${reset}            ${dim}—${reset} Return from most submenus`);
    console.log(`│   ${dim}0${reset} / ${dim}q${reset}            ${dim}—${reset} Exit the application`);
    console.log(`│   ${dim}?${reset}               ${dim}—${reset} Show this help screen`);
    
    console.log(`│`);
    console.log(`│ ${bold}MAIN MENU SHORTCUTS:${reset}`);
    console.log(`│   ${dim}1-5${reset}              ${dim}—${reset} Select performance profiles`);
    console.log(`│   ${dim}6${reset}               ${dim}—${reset} Custom mode (services/processes)`);
    console.log(`│   ${dim}7${reset}               ${dim}—${reset} View system services`);
    console.log(`│   ${dim}8${reset}               ${dim}—${reset} View running processes`);
    console.log(`│   ${dim}9${reset}               ${dim}—${reset} Theme settings`);
    console.log(`│   ${dim}m${reset}               ${dim}—${reset} System monitor`);
    console.log(`│   ${dim}g${reset}               ${dim}—${reset} Diagnostics`);
    console.log(`│   ${dim}d${reset}               ${dim}—${reset} Toggle density (compact/detailed)`);
    console.log(`│   ${dim}l${reset}               ${dim}—${reset} Toggle live redraw`);
    console.log(`│   ${dim}a${reset}               ${dim}—${reset} Toggle screen-reader-friendly linear output`);
    console.log(`│   ${dim}r${reset}               ${dim}—${reset} Refresh system data`);
    console.log(`│   ${dim}0${reset} / ${dim}q${reset}           ${dim}—${reset} Exit application`);
    
    console.log(`│`);
    console.log(`│ ${bold}VISUAL INDICATORS:${reset}`);
    console.log(`│   ${success}●${reset} ${dim}—${reset} Currently active selection`);
    console.log(`│   ${dim}○${reset} ${dim}—${reset} Available option`);
    console.log(`│   ${primary}← Active${reset}   ${dim}—${reset} Currently applied setting`);
    
    console.log(`│`);
    console.log(`│ ${bold}STATUS COLORS:${reset}`);
    console.log(`│   ${success}Green${reset}          ${dim}—${reset} Normal operation`);
    console.log(`│   ${accent}Yellow${reset}         ${dim}—${reset} Moderate usage`);
    console.log(`│   ${warning}Orange/Red${reset}    ${dim}—${reset} High usage/warning`);
    
    console.log(`╰─────────────────────────────────────────────────────────────────${reset}`);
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
      await this.handleMenuChoice(choice);
    }
  }

  async handleMenuChoice(choice) {
    const normalized = choice.toLowerCase();
    const profileIndex = parseInt(choice, 10) - 1;

    if (profileIndex >= 0 && profileIndex < PROFILE_ORDER.length) {
      await this.applyProfile(PROFILE_ORDER[profileIndex]);
      return;
    }

    switch (normalized) {
      case '?': 
        this.showHelp();
        await this.pause();
        break;
      case '6': await this.showCustomMode(); break;
      case '7': await this.showServices(); break;
      case '8': await this.showProcesses(); break;
      case '9': await this.showThemeSettings(); break;
      case 'm': await this.showSystemMonitor(); break;
      case 'g': await this.showDiagnostics(); break;
      case 'd':
        if (this.screenReaderMode) {
          this.showWarning('Detailed density is required in screen reader mode.');
          await this.pause();
          break;
        }
        this.setDensity(this.density === 'compact' ? 'detailed' : 'compact');
        await this.saveConfig();
        break;
      case 'l':
        if (this.screenReaderMode) {
          this.showWarning('Live redraw is disabled in screen reader mode.');
          await this.pause();
          break;
        }
        this.liveRedraw = !this.liveRedraw;
        this.applyLiveRedrawState();
        await this.saveConfig();
        break;
      case 'a':
        this.setScreenReaderMode(!this.screenReaderMode);
        await this.saveConfig();
        this.showSuccess(`Screen reader mode ${this.screenReaderMode ? 'enabled' : 'disabled'}.`);
        await this.pause();
        break;
      case 'r':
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
        break;
      case '0':
      case 'q':
        this.shutdown();
        break;
      default:
        if (normalized !== '') {
          this.showError(`Unknown option: ${choice}`);
          await this.delay(1000);
        }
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

      console.log(`\n${warning}${bold}⚠  ${confirmInfo.title || profile?.name}${reset}`);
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

  async showServices() {
    this.clear();
    this.printHeader();

    console.log(formatHeader('📋 Manageable Services'));
    console.log(formatSubtle(`${this.services.length} services tracked\n`));

    if (this.services.length === 0) {
      console.log(formatSubtle('No manageable services detected.'));
      await this.pause();
      return;
    }

    // Enhanced display with better formatting
    this.services.forEach((service, idx) => {
      const meta = SAFE_SERVICES[service.name] || {};
      const impactLevel = meta.impact || 'Unknown';
      const powerUsage = meta.power || '?';
      const isSafe = service.safe !== false;

      // Format service name with color
      const serviceName = formatServiceName(service.name, this.theme);
      
      // Format status
      const status = service.active 
        ? formatSuccess('● Active') 
        : formatSubtle('○ Inactive');
      
      // Format caution indicator
      const caution = isSafe ? '' : formatWarning(' ⚠');
      
      // Format impact
      const impact = formatImpact(impactLevel, this.theme);
      
      // Main service line
      const mainLine = `${String(idx + 1).padStart(2)}. ${serviceName.padEnd(24)} ${status}${caution} (${impact}, ~${powerUsage})`;
      console.log(mainLine);
      
      // Detailed description for non-compact mode
      if (meta.what && this.density !== 'compact') {
        const description = `    ${formatSubtle(meta.what)}`;
        console.log(description);
      }
      
      // Fedora-specific info for relevant services
      if (this.density !== 'compact') {
        const fedoraServices = ['bluetooth', 'cups', 'avahi-daemon', 'ModemManager', 
                              'irqbalance', 'thermald', 'switcheroo-control'];
        if (fedoraServices.includes(service.name)) {
          const fedoraInfo = this.getTuiFedoraInfo(service.name);
          if (fedoraInfo) {
            console.log(`    ${formatInfo('🐧')} ${formatSubtle(fedoraInfo)}`);
          }
        }
      }
    });

    console.log(`\n${formatSubtle(formatWarning('⚠') + ' = may conflict with other power tools or reduce security')}`);
    
    // Add legend
    console.log(`\n${formatSubtle('Impact Legend:')}`);
    console.log(`  ${formatImpact('Low', this.theme)} - Minimal system impact`);
    console.log(`  ${formatImpact('Medium', this.theme)} - Moderate system impact`);
    console.log(`  ${formatImpact('High', this.theme)} - Significant system impact`);
    
    await this.pause();
  }

  async showProcesses() {
    this.clear();
    this.printHeader();
    const { bold, dim, reset } = this.theme;

    console.log(`${bold}💻 Top Processes (by CPU)${reset}`);
    console.log(`${dim}${this.processes.length} processes${reset}\n`);

    const sorted = [...this.processes].sort((a, b) => b.cpu - a.cpu);
    sorted.slice(0, 15).forEach((proc, idx) => {
      const cpuBar = this.progressBar.render(proc.cpu, 100, '');
      const name = proc.name.substring(0, 24).padEnd(24);
      console.log(
        `${String(idx + 1).padStart(2)}. ${name} ${cpuBar}  ` +
        `${dim}RAM${reset} ${formatBytes(proc.rss).padStart(7)}`
      );
    });

    await this.pause();
  }

  async showThemeSettings() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success } = this.theme;

      console.log(`${bold}🎨 Theme Selection${reset}`);
      console.log(`${dim}Color mode: ${this.theme.mode}${reset}\n`);

      // Render each theme's name in its own primary color so the list doubles
      // as a live preview of the palette.
      THEME_KEYS.forEach((key, idx) => {
        const theme = THEMES[key];
        const marker = key === this.themeKey ? `${success}✓${reset}` : ' ';
        const swatch =
          `${theme.primary}██${reset}${theme.success}██${reset}` +
          `${theme.warning}██${reset}${theme.error}██${reset}${theme.info}██${reset}`;
        console.log(
          `${marker} ${String(idx + 1).padStart(2)}. ${swatch}  ` +
          `${theme.primary}${theme.name}${reset}`
        );
      });

      console.log(`\n${dim}Enter a number to apply, or press Enter to go back.${reset}`);
      const answer = await this.ask(`${this.theme.primary}Theme: ${reset}`);
      if (!this.running || answer === '') return;

      const index = parseInt(answer, 10) - 1;
      if (index >= 0 && index < THEME_KEYS.length) {
        this.setTheme(THEME_KEYS[index]);
        await this.saveConfig();
        console.log(`${this.theme.success}✓ Theme set to ${this.theme.name} (saved)${this.theme.reset}`);
        await this.delay(700);
      } else {
        console.log(`${this.theme.error}Invalid theme number.${this.theme.reset}`);
        await this.delay(800);
      }
    }
  }

  // --- System Monitor --------------------------------------------------------

  // One context per draw: it folds the active style together with the global
  // theme (including the accent fallback that keeps fixed-accent styles legible
  // on light themes) so nothing below has to think about escape codes.
  monitorContext(width) {
    return createRenderContext({
      theme: this.theme,
      themeKey: this.themeKey,
      style: getStyle(this.monitorStyleId),
      bold: this.monitorBold,
      underline: this.monitorUnderline,
      precision: this.monitorPrecision,
      barWidth: BAR_WIDTH[this.density] ?? BAR_WIDTH.detailed,
      width
    });
  }

  // The process strip is only worth its row when a process list is actually on
  // screen — either its own panel, or the one Split View docks at the bottom.
  showsProcessPanel() {
    return this.monitorFields.topProcesses || this.monitorLayout === 'split';
  }

  // Same information in both positions; only the shape changes. That is what
  // keeps all 6 layouts x 2 legend positions consistent without 12 code paths.
  legendLines(ctx, vertical) {
    const { dim, reset, success } = this.theme;
    const state = id => (this.monitorFields[id] ? `${success}ON ${reset}` : `${dim}OFF${reset}`);

    if (vertical) {
      return [
        `${ctx.accent}${ctx.text.header}FIELDS${reset}`,
        ...MONITOR_FIELDS.map(field =>
          `${dim}[${field.key}]${reset} ${field.short.padEnd(6)} ${state(field.id)}`
        )
      ];
    }

    const lines = [];
    for (let i = 0; i < MONITOR_FIELDS.length; i += 3) {
      lines.push(
        MONITOR_FIELDS.slice(i, i + 3)
          .map(field => `${dim}[${field.key}]${reset} ${field.label.padEnd(14)} ${state(field.id)}`)
          .join('  ')
      );
    }
    return lines;
  }

  // Returns the row's text alongside the screen regions each button occupies, so
  // a click can be resolved back to a view without re-deriving the geometry.
  processButtonRow(ctx, row) {
    const { dim, reset } = this.theme;
    let line = `   ${dim}Processes:${reset} `;
    const targets = [];

    PROCESS_VIEWS.forEach(view => {
      const text = ` ${view.label} `;
      const active = view.id === this.processView;
      const colStart = plainWidth(line) + 1;
      const segment = active
        ? `${ctx.accent}${ctx.text.header}[${text}]${reset} `
        : `${dim}[${text}]${reset} `;
      line += segment;
      targets.push({
        row,
        colStart,
        colEnd: plainWidth(line),
        action: { type: 'processView', id: view.id }
      });
    });

    return { line, targets };
  }

  monitorChrome(ctx) {
    const { dim, reset, success } = this.theme;
    const style = getStyle(this.monitorStyleId);
    const layout = MONITOR_LAYOUTS.find(entry => entry.id === this.monitorLayout);
    const onOff = value => (value ? `${success}ON${reset}` : `${dim}off${reset}`);
    const rule = `   ${dim}${'─'.repeat(72)}${reset}`;

    const lines = [...this.headerLines()];
    const targets = [];

    // Say so when a style's signature color has been dropped, otherwise picking
    // "Matrix Rain" on a light theme just looks broken.
    const accentNote = isAccentOverridden(style, this.themeKey)
      ? ` ${dim}(theme accent)${reset}`
      : '';
    lines.push(
      `   ${ctx.accent}${ctx.text.header}🌡️  System Monitor${reset}  ` +
      `${dim}${style.name}${reset}${accentNote}${dim} · ${layout?.name ?? this.monitorLayout}${reset}`
    );
    lines.push(rule);
    lines.push(
      `   ${dim}[t]${reset} Style  ${dim}[v]${reset} Layout  ` +
      `${dim}[h]${reset} Legend:${this.monitorLegend}  ` +
      `${dim}[b]${reset} Bold:${onOff(this.monitorBold)}  ` +
      `${dim}[l]${reset} Underline:${onOff(this.monitorUnderline)}`
    );
    lines.push(
      `   ${dim}[p]${reset} Precision:${this.monitorPrecision}  ` +
      `${dim}[u]${reset} Rate:${(this.monitorRefreshRateMs / 1000).toFixed(1)}s  ` +
      `${dim}[a]${reset} Auto:${onOff(this.monitorAutoRedraw)}  ` +
      `${dim}[1-0]${reset} Fields  ${dim}[q]${reset} Exit`
    );
    const panelKeys = SINGLE_PANEL_LAYOUTS.has(this.monitorLayout) ? `  ${dim}[←/→]${reset} Panel` : '';
    lines.push(`   ${dim}[w/s or ↑/↓]${reset} Scroll${panelKeys}  ${dim}[c]${reset} Cycle process view`);

    if (this.showsProcessPanel()) {
      // The strip sits in the fixed chrome rather than the scrolling body, so a
      // click always lands on the button the user can see.
      const { line, targets: hits } = this.processButtonRow(ctx, lines.length + 1);
      lines.push(line);
      const processRow = lines.length;
      hits.forEach(target => targets.push({ ...target, row: processRow }));
    }

    lines.push(rule);
    return { lines, targets };
  }

  drawMonitorScreen(stats) {
    const { dim, reset } = this.theme;
    const columns = process.stdout.columns || 80;
    const anyEnabled = MONITOR_FIELD_IDS.some(id => this.monitorFields[id]);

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

    const rows = process.stdout.rows || 24;
    const visibleHeight = Math.max(5, rows - chrome.lines.length - 2);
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

  async showSystemMonitor() {
    this.monitorScrollOffset = 0;
    this.monitorMaxScroll = 0;

    let stats = null;
    let fetchPromise = null;
    const fetchStats = async () => {
      if (!MONITOR_FIELD_IDS.some(id => this.monitorFields[id])) return;
      if (fetchPromise) return fetchPromise;
      fetchPromise = (async () => {
        try {
          stats = await monitor.getExtendedStats();
        } catch (e) {
          // A failed sample should not tear the monitor down; keep the last one.
        } finally {
          fetchPromise = null;
        }
      })();
      return fetchPromise;
    };

    await fetchStats();
    this.drawMonitorScreen(stats);

    let redrawTimer = null;
    let redrawInFlight = false;
    const startTimer = () => {
      if (redrawTimer) clearInterval(redrawTimer);
      redrawTimer = null;
      if (!this.monitorAutoRedraw) return;
      redrawTimer = setInterval(async () => {
        if (redrawInFlight) return;
        redrawInFlight = true;
        try {
          await fetchStats();
          this.drawMonitorScreen(stats);
        } finally {
          redrawInFlight = false;
        }
      }, this.monitorRefreshRateMs);
      redrawTimer.unref?.();
    };
    startTimer();

    // The line-based interface would swallow single keypresses, so it steps
    // aside for raw mode and is rebuilt on the way out.
    this.rl.close();

    const wasRaw = process.stdin.isRaw;
    const wasPaused = process.stdin.isPaused();
    process.stdin.setRawMode(true);
    process.stdin.resume();
    enableMouse();
    const terminalInput = createTerminalInput();

    let keepRunning = true;

    const applyFieldToggle = async (id) => {
      this.monitorFields[id] = !this.monitorFields[id];
      await fetchStats();
      await this.saveConfig();
    };

    const handleInput = async ({ clicks, keys }) => {
      if (clicks.length > 0) {
        const actions = clicks
          .map(click => hitTest(this.clickTargets, click))
          .filter(Boolean);
        let changed = false;
        for (const action of actions) {
          if (action.type === 'processView' && action.id !== this.processView) {
            this.processView = action.id;
            changed = true;
          }
        }
        if (changed) {
          await this.saveConfig();
          this.drawMonitorScreen(stats);
          return;
        }
      }

      for (const key of keys) {
        const str = key.str ?? '';
        const name = key.name;

        if (str === 'q' || name === 'escape' || (key.ctrl && name === 'ctrl-c')) {
          keepRunning = false;
          return;
        }

        const field = MONITOR_FIELDS.find(entry => entry.key === str);
        if (field) {
          await applyFieldToggle(field.id);
        } else if (name === 'up' || str === 'w' || str === 'k') {
          this.monitorScrollOffset = Math.max(0, this.monitorScrollOffset - 1);
        } else if (name === 'down' || str === 's' || str === 'j') {
          this.monitorScrollOffset = Math.min(this.monitorMaxScroll, this.monitorScrollOffset + 1);
        } else if (name === 'pageup') {
          this.monitorScrollOffset = Math.max(0, this.monitorScrollOffset - 5);
        } else if (name === 'pagedown') {
          this.monitorScrollOffset = Math.min(this.monitorMaxScroll, this.monitorScrollOffset + 5);
        } else if (name === 'left' || name === 'right') {
          if (SINGLE_PANEL_LAYOUTS.has(this.monitorLayout)) {
            const step = name === 'right' ? 1 : -1;
            this.monitorFocusIndex = Math.max(0, this.monitorFocusIndex + step);
            this.monitorScrollOffset = 0;
          }
        } else if (str === 'a') {
          this.monitorAutoRedraw = !this.monitorAutoRedraw;
          startTimer();
          await this.saveConfig();
        } else if (str === 't' || str === 'T') {
          const step = str === 'T' ? prevIn : nextIn;
          this.setMonitorStyle(step(STYLE_IDS, this.monitorStyleId));
          await this.saveConfig();
        } else if (str === 'v' || str === 'V') {
          const step = str === 'V' ? prevIn : nextIn;
          this.monitorLayout = step(MONITOR_LAYOUT_IDS, this.monitorLayout);
          this.monitorScrollOffset = 0;
          await this.saveConfig();
        } else if (str === 'h') {
          this.monitorLegend = nextIn(LEGEND_POSITIONS, this.monitorLegend);
          await this.saveConfig();
        } else if (str === 'b') {
          this.monitorBold = !this.monitorBold;
          await this.saveConfig();
        } else if (str === 'l') {
          this.monitorUnderline = !this.monitorUnderline;
          await this.saveConfig();
        } else if (str === 'c') {
          this.processView = nextProcessView(this.processView);
          await this.saveConfig();
        } else if (str === 'p') {
          this.monitorPrecision = (this.monitorPrecision + 1) % PRECISION_STEPS;
          await this.saveConfig();
        } else if (str === 'u') {
          this.monitorRefreshRateMs = nextIn(REFRESH_RATES_MS, this.monitorRefreshRateMs);
          startTimer();
          await this.saveConfig();
        } else {
          continue;
        }

        this.drawMonitorScreen(stats);
        return;
      }
    };

    // Own the raw stream — do not use readline.emitKeypressEvents here.
    const onData = async (chunk) => {
      if (!keepRunning || this.hasShutDown) return;
      try {
        await handleInput(terminalInput.feed(chunk));
      } catch (error) {
        console.warn('Monitor input handling failed:', error?.message || error);
      }
    };

    process.stdin.on('data', onData);

    try {
      while (keepRunning && !this.hasShutDown) {
        await this.delay(60);
      }
    } finally {
      // Mouse tracking is a mode the terminal stays in, so it has to be turned off
      // on the way out or the user's shell fills with escape sequences.
      keepRunning = false;
      if (redrawTimer) {
        clearInterval(redrawTimer);
        redrawTimer = null;
      }
      disableMouse();
      terminalInput.reset();
      process.stdin.removeListener('data', onData);
      try {
        if (process.stdin.isTTY) process.stdin.setRawMode(wasRaw);
      } catch {
        // stdin may already be closed
      }
      if (wasPaused) process.stdin.pause();
    }

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
  }

  // --- Diagnostics -------------------------------------------------------------

  async showDiagnostics() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, warning, danger, primary } = this.theme;

      console.log(`${bold}🩺 Diagnostics${reset}`);
      this.showLoading('Checking system');
      let findings = [];
      try {
        findings = await diagnosis.getFindings();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to run diagnostics: ${error.message}`);
      }

      if (findings.length === 0) {
        console.log(`${dim}No issues detected.${reset}`);
        console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      } else {
        const severityColor = { critical: danger, warning, info: primary };
        findings.forEach((finding, idx) => {
          const color = severityColor[finding.severity] || dim;
          console.log(`${String(idx + 1).padStart(2)}. ${color}[${finding.severity.toUpperCase()}]${reset} ${bold}${finding.title}${reset}`);
          console.log(`    ${dim}${finding.detail}${reset}`);
          if (finding.suggestedFix) {
            console.log(`    ${success}Fix available:${reset} ${finding.suggestedFix.label} ${dim}(type ${idx + 1} to apply)${reset}`);
          }
        });
        console.log(`\n${dim}Commands: <number> apply fix · r refresh · Enter back${reset}`);
      }

      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const index = parseInt(answer, 10) - 1;
      const finding = findings[index];
      if (!finding) {
        this.showError(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!finding.suggestedFix) {
        this.showWarning('No automatic fix available for this finding.');
        await this.delay(1000);
        continue;
      }

      console.log(`\n${this.theme.primary}Applying: ${finding.suggestedFix.label}...${this.theme.reset}`);
      const result = await applyDiagnosisFix(finding.id);
      this.selectedProfile = tuning.getCurrentProfileKey() || 'none';
      this.reportResult(result, `${finding.suggestedFix.label} applied`);
      await this.pause();
    }
  }

  async showCustomMode() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, warning } = this.theme;

      console.log(`${bold}⚙️  Custom Mode${reset}`);
      console.log(`${dim}Toggle individual services and processes, then apply.${reset}\n`);

      console.log(`${bold}Services${reset} ${dim}(s<n> to toggle)${reset}`);
      this.services.forEach((service, idx) => {
        const checked = this.customServices.has(service.name) ? `${success}[x]${reset}` : `${dim}[ ]${reset}`;
        const caution = service.safe ? '' : ` ${warning}⚠${reset}`;
        console.log(`  ${checked} s${String(idx + 1).padEnd(2)} ${service.name}${caution}`);
      });

      const topProcesses = this.processes
        .filter(proc => proc.killable !== false && tuning.isKillableProcess(proc.name))
        .sort((a, b) => b.cpu - a.cpu)
        .slice(0, 10);
      console.log(`\n${bold}Top Processes${reset} ${dim}(p<n> to toggle)${reset}`);
      topProcesses.forEach((proc, idx) => {
        const checked = this.customProcesses.has(proc.name) ? `${success}[x]${reset}` : `${dim}[ ]${reset}`;
        console.log(`  ${checked} p${String(idx + 1).padEnd(2)} ${proc.name.substring(0, 40)} ${dim}${proc.cpu.toFixed(1)}%${reset}`);
      });

      console.log(`\n${dim}Commands: s<n>/p<n> toggle · c clear · a apply · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      if (answer === 'c') {
        this.customServices.clear();
        this.customProcesses.clear();
        continue;
      }

      if (answer === 'a') {
        await this.applyCustom();
        continue;
      }

      const match = /^([sp])(\d+)$/.exec(answer);
      if (!match) {
        console.log(`${this.theme.error}Unknown command: ${answer}${this.theme.reset}`);
        await this.delay(800);
        continue;
      }

      const [, kind, numStr] = match;
      const index = parseInt(numStr, 10) - 1;
      if (kind === 's') {
        const service = this.services[index];
        if (service) this.toggle(this.customServices, service.name);
      } else {
        const proc = topProcesses[index];
        if (proc) this.toggle(this.customProcesses, proc.name);
      }
    }
  }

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

const app = new PerformanceModeTUI();
app.init().catch(err => {
  app.shutdown();
  console.error(`${app.theme.error}💥 Fatal Application Error${app.theme.reset}`);
  console.error(`${app.theme.error}Error${app.theme.reset}: ${err.message}`);
  console.error(`${app.theme.muted}The application has terminated unexpectedly.${app.theme.reset}`);
  console.error(`${app.theme.muted}Please restart the application.${app.theme.reset}`);
  process.exit(1);
});
