#!/usr/bin/env node

// Terminal UI Performance Mode Manager
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { applyDiagnosisFix } from '../shared/apply-fix.js';
import { recovery } from '../shared/error-recovery.js';
import { warn as logWarn } from '../shared/log.js';
import { powertop, isRunningAsRoot } from '../shared/monitoring/powertop-service.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import {
  KNOWN_KERNEL_PARAMS, readCurrentCmdline, parseCmdlineValue, applyKernelParam
} from '../shared/tuning/kernel-cmdline-service.js';
import { dependencyService, KNOWN_DEPENDENCIES } from '../shared/tuning/dependency-service.js';
import { runSensitiveActionFlow } from './sensitive-action-flow.js';
import systemIntelligence from '../shared/monitoring/system-intelligence-service.js';
import governance from '../shared/monitoring/governance-service.js';
import cgroupLimits from '../shared/tuning/cgroup-limits-service.js';
import configSnapshots from '../shared/tuning/config-snapshot-service.js';
import { buildHealthReportMarkdown } from '../shared/reporting/health-report-service.js';
import benchmarkService from '../shared/reporting/benchmark-service.js';
import amdService from '../shared/monitoring/amd-service.js';
import ryzenadjService from '../shared/tuning/ryzenadj-service.js';
import amdGpuTuning from '../shared/tuning/amd-gpu-tuning-service.js';
import firmwareService from '../shared/monitoring/firmware-service.js';
import firmwareStaging from '../shared/tuning/firmware-staging-service.js';
import firmwareValidation from '../shared/monitoring/firmware-validation-service.js';
import platformService from '../shared/monitoring/platform-service.js';
import systemOps from '../shared/monitoring/system-ops-service.js';
import systemdHardening from '../shared/tuning/systemd-hardening-service.js';
import cronMigration from '../shared/tuning/cron-migration-service.js';
import etcConfig from '../shared/tuning/etc-config-service.js';
import dracutTuning from '../shared/tuning/dracut-tuning-service.js';
import kernelTuning from '../shared/monitoring/kernel-tuning-service.js';
import advancedTuning from '../shared/monitoring/advanced-tuning-service.js';
import systemHealth from '../shared/monitoring/system-health-service.js';
import systemHealthTuning from '../shared/tuning/system-health-tuning-service.js';
import desktopStability from '../shared/monitoring/desktop-stability-service.js';
import desktopStabilityTuning from '../shared/tuning/desktop-stability-tuning-service.js';
import psiService from '../shared/monitoring/psi-service.js';
import psiTuning from '../shared/tuning/psi-tuning-service.js';
import { buildSparklineSeries } from '../shared/monitoring/psi-intelligence.js';
import unifiedConfig from '../shared/tuning/unified-config-service.js';
import {
  renderSparkline,
  SEMANTIC_SEVERITY,
} from '../shared/monitoring/advanced-tuning-intelligence.js';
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
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · i Intel · v Gov · y AMD · f Firmware · k Kernel · s Setup · h Health · b Stability · j PSI · t Advanced · u System · ` +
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
    console.log(`│  p. 🔋 ${bold}Power${reset} ${dim}— estimated per-process CPU/GPU power draw${reset}`);
    console.log(`│  i. 🧠 ${bold}Intelligence${reset} ${dim}— zram, PSI, boot diff, I/O schedulers${reset}`);
    console.log(`│  v. ⚖️  ${bold}Governance${reset} ${dim}— impact ranker, cgroups, Flatpak, audit/SELinux${reset}`);
    console.log(`│  y. 🔴 ${bold}AMD${reset} ${dim}— RyzenAdj, amdgpu, P-State, ROCm, AGESA${reset}`);
    console.log(`│  f. 📦 ${bold}Firmware${reset} ${dim}— fwupd/LVFS, policies, OEM, battery${reset}`);
    console.log(`│  k. ⚙️  ${bold}Kernel Params${reset} ${dim}— boot-time parameters via grubby (careful!)${reset}`);
    console.log(`│  s. 🧩 ${bold}Dependencies${reset} ${dim}— install/remove optional helpers (ksshaskpass)${reset}`);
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
      console.log(`│   ${dim}p${reset}               ${dim}—${reset} Per-Process Power`);
      console.log(`│   ${dim}i${reset}               ${dim}—${reset} System Intelligence`);
      console.log(`│   ${dim}v${reset}               ${dim}—${reset} Process & Resource Governance`);
      console.log(`│   ${dim}y${reset}               ${dim}—${reset} AMD CPU/APU/GPU Management`);
      console.log(`│   ${dim}f${reset}               ${dim}—${reset} Firmware & Platform`);
      console.log(`│   ${dim}k${reset}               ${dim}—${reset} Kernel Parameter Manager`);
    console.log(`│   ${dim}s${reset}               ${dim}—${reset} Dependencies`);
    console.log(`│   ${dim}h${reset}               ${dim}—${reset} System Health (DNS, journal, USB, SMART)`);
    console.log(`│   ${dim}b${reset}               ${dim}—${reset} Stability (watchdog, OOM, scheduler)`);
    console.log(`│   ${dim}t${reset}               ${dim}—${reset} Advanced Tuning (THP, NUMA, I/O, TCP)`);
    console.log(`│   ${dim}u${reset}               ${dim}—${reset} System Administration`);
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
      case 'p': await this.showPower(); break;
      case 'i': await this.showIntelligence(); break;
      case 'v': await this.showGovernance(); break;
      case 'y': await this.showAmd(); break;
      case 'f': await this.showFirmware(); break;
      case 'u': await this.showSystemOps(); break;
      case 'k': await this.showKernelParams(); break;
      case 's': await this.showDependencies(); break;
      case 'h': await this.showHealth(); break;
      case 'b': await this.showStability(); break;
      case 'j': await this.showPsi(); break;
      case 't': await this.showAdvanced(); break;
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
        logWarn('Monitor input handling failed:', error?.message || error);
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

  async showPower() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}🔋 Per-Process Power${reset}`);
      console.log(`${dim}Estimated CPU/GPU power draw per process (proportional share, not true metering).${reset}\n`);
      this.showLoading('Sampling CPU/GPU power');

      let entries = [];
      let powertopEstimates = { available: false, byName: {} };
      try {
        entries = await monitor.getProcessPower();
        if (isRunningAsRoot()) {
          await powertop.refresh();
          powertopEstimates = powertop.getProcessEstimates();
        }
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to sample process power: ${error.message}`);
      }

      if (entries.length === 0) {
        console.log(`${dim}No active CPU/GPU consumers detected.${reset}`);
      } else {
        entries.slice(0, 15).forEach((entry, idx) => {
          const gpuLabel = entry.estGpuPowerW == null ? 'n/a' : `${entry.estGpuPowerW.toFixed(1)}W`;
          const powertopWatts = powertopEstimates.available
            ? powertopEstimates.byName[entry.name?.toLowerCase()]
            : undefined;
          const powertopLabel = powertopWatts != null ? ` ${dim}(powertop: ${powertopWatts.toFixed(2)}W)${reset}` : '';
          console.log(
            `${String(idx + 1).padStart(2)}. ${entry.name.substring(0, 20).padEnd(20)} ` +
            `${dim}CPU${reset} ${entry.cpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${entry.estCpuPowerW.toFixed(1)}W  ` +
            `${dim}GPU${reset} ${entry.gpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${gpuLabel}${powertopLabel}`
          );
        });
      }

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }

  async showIntelligence() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🧠 System Intelligence${reset}`);
      console.log(`${dim}CPU/thermal, network, zram, boot diffs, and I/O scheduler guidance.${reset}\n`);
      this.showLoading('Sampling intelligence');

      let snapshot = null;
      try {
        snapshot = await systemIntelligence.getSystemIntelligence({ recordSnapshot: true });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Intelligence unavailable: ${error.message}`);
      }

      if (snapshot?.cpuThermal) {
        const cpu = snapshot.cpuThermal;
        console.log(`${bold}CPU / Thermal${reset}`);
        console.log(`  ${cpu.tempC?.toFixed?.(1) ?? '—'}°C · headroom ${cpu.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C`);
        if (cpu.throttle?.throttling) {
          console.log(`  ${this.theme.warning}⚠ throttling: ${cpu.throttle.reason ?? 'yes'}${reset}`);
        }
        console.log(`  governor ${cpu.governor?.current ?? '—'} → ${cpu.governor?.recommended ?? '—'}`);
        console.log(`  EPP ${cpu.epp?.current ?? '—'} (recommended ${cpu.epp?.recommended ?? '—'})`);
      }

      if (snapshot?.network) {
        const net = snapshot.network;
        console.log(`\n${bold}Network${reset}`);
        console.log(`  gateway ${net.gateway ?? '—'}${net.gatewayRttMs != null ? ` · ${net.gatewayRttMs.toFixed(1)}ms` : ''}`);
        if (net.wifi?.signalDbm != null) {
          console.log(`  wifi ${net.wifi.iface}: ${net.wifi.signalDbm} dBm`);
        }
        for (const row of (net.dns?.ranked ?? []).slice(0, 3)) {
          console.log(`  dns ${row.label}: ${row.ok ? `${row.latencyMs?.toFixed?.(0)}ms` : 'failed'}`);
        }
        for (const hint of (net.bottleneck?.hints ?? []).slice(0, 2)) {
          console.log(`  bottleneck: ${hint}`);
        }
      }

      if (snapshot?.memory) {
        const mem = snapshot.memory;
        console.log(`\n${bold}Memory / zram${reset}`);
        if (mem.zswap?.conflict) {
          console.log(`  ${this.theme.warning}⚠ zswap + zram conflict detected${reset}`);
        }
        if (mem.pressure?.level && mem.pressure.level !== 'ok') {
          console.log(`  PSI: ${mem.pressure.level} (some ${mem.pressure.some10 ?? '—'}, full ${mem.pressure.full10 ?? '—'})`);
        }
        for (const dev of mem.zramDevices ?? []) {
          console.log(
            `  ${dev.name} ${dev.algorithm} ratio=${dev.compRatio?.toFixed?.(2) ?? '—'} saved=${dev.memorySavedBytes ?? 0}B`
          );
        }
        if (mem.vm?.zramTuning?.issues?.length) {
          console.log(`  VM tuning: ${mem.vm.swappiness}/${mem.vm.pageCluster} (recommended 180/0)`);
        }
      }

      if (snapshot?.boot?.available) {
        const timing = snapshot.boot.snapshot?.timing;
        console.log(`\n${bold}Boot${reset}`);
        console.log(`  total ${timing?.totalSec?.toFixed?.(1) ?? '—'}s · userspace ${timing?.userspaceSec?.toFixed?.(1) ?? '—'}s`);
        if (snapshot.boot.diff?.regressions?.length) {
          const top = snapshot.boot.diff.regressions[0];
          console.log(`  regression: ${top.unit} +${top.deltaSec.toFixed(1)}s`);
        }
        for (const opt of (snapshot.boot.optimizations ?? []).slice(0, 3)) {
          console.log(`  tip: ${opt.unit} — ${opt.reason}`);
        }
        if (snapshot.boot.plot?.path) {
          console.log(`  plot: ${snapshot.boot.plot.path}`);
        }
      }

      if (snapshot?.storage) {
        console.log(`\n${bold}Storage / I/O${reset}`);
        console.log(`  fstrim.timer: ${snapshot.storage.fstrim?.healthy ? 'active' : 'inactive'}`);
        for (const dev of (snapshot.storage.suboptimalSchedulers ?? []).slice(0, 3)) {
          console.log(`  ${dev.name}: ${dev.scheduler} → ${dev.recommendation?.suggested} (${dev.deviceClass})`);
        }
        for (const sample of (snapshot.storage.ioLatency ?? []).slice(0, 3)) {
          console.log(`  ${sample.device}: util ${sample.utilPercent.toFixed(1)}% q-lat ${sample.avgQueueLatencyMs.toFixed(2)}ms`);
        }
      }

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }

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

  async showStability() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🛡️ Desktop Stability & Responsiveness${reset}`);
      console.log(`${dim}Watchdog, OOM, hung tasks, scheduler, priorities, C-states, power conflicts.${reset}\n`);
      this.showLoading('Sampling stability');

      let snap = null;
      try {
        snap = await desktopStability.getDesktopStabilitySnapshot({ workload: 'desktop' });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Stability unavailable: ${error.message}`);
      }

      if (snap?.alerts?.length) {
        console.log(`${bold}Alerts${reset}`);
        for (const a of snap.alerts.slice(0, 6)) console.log(`  ${this.severityPrefix('warning')} ${a}`);
      }

      if (snap?.watchdog) {
        console.log(`\n${bold}Watchdog${reset}`);
        for (const v of snap.watchdog.values ?? []) {
          const rec = snap.watchdog.recommendations?.find(r => r.key === v.key);
          const mark = rec && v.current !== rec.recommended ? 'warning' : 'healthy';
          console.log(`  ${this.severityPrefix(mark)} ${v.key}=${v.current ?? '—'}${rec ? ` → ${rec.recommended}` : ''}`);
        }
        const hw = snap.watchdog.hardware ?? {};
        console.log(`  /dev/watchdog ${hw.devWatchdog ? 'yes' : 'no'} · sp5100_tco ${hw.sp5100Loaded ? 'loaded' : 'no'}`);
      }

      if (snap?.oom) {
        console.log(`\n${bold}OOM${reset} PSI=${snap.oom.psi?.level ?? '—'} · ${snap.oom.events?.length ?? 0} kills (30d)`);
        for (const e of (snap.oom.events ?? []).slice(0, 4)) {
          console.log(`  ${e.comm} pid ${e.pid}`);
        }
      }

      if (snap?.hung?.tasks?.length) {
        console.log(`\n${bold}Hung tasks${reset}`);
        for (const t of snap.hung.tasks.slice(0, 4)) {
          console.log(`  ${this.severityPrefix('critical')} ${t.comm} pid ${t.pid} · ${t.seconds}s`);
        }
      }

      if (snap?.scheduler) {
        console.log(`\n${bold}Scheduler${reset} (${snap.scheduler.scheduler})`);
        for (const tu of (snap.scheduler.tunables ?? []).slice(0, 4)) {
          console.log(`  ${tu.key}=${tu.current ?? '—'}`);
        }
      }

      if (snap?.priorities?.audited?.length) {
        const mm = snap.priorities.audited.filter(r => r.mismatch).slice(0, 4);
        if (mm.length) {
          console.log(`\n${bold}Priority mismatches${reset}`);
          for (const r of mm) console.log(`  ${r.name} nice=${r.nice} → rule ${r.rule?.label}`);
        }
      }

      if (snap?.cstates?.states?.length) {
        console.log(`\n${bold}C-states${reset}`);
        for (const s of snap.cstates.states.slice(0, 4)) {
          console.log(`  ${s.name} ${s.residencyPct?.toFixed?.(1) ?? '—'}%`);
        }
      }

      if (snap?.power?.conflicts?.length) {
        console.log(`\n${bold}Power conflicts${reset}`);
        for (const c of snap.power.conflicts) console.log(`  ${c.a} + ${c.b}`);
      }

      console.log(`\n${dim}Commands: z zen preset · w softlockup_panic=1 · s systemd watchdog · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'z') {
        const result = await desktopStabilityTuning.applySchedulerPreset('zen-desktop');
        if (result.success) this.showSuccess('Zen Desktop scheduler preset applied');
        else this.showError(result.error || 'Preset failed');
        continue;
      }
      if (answer === 'w') {
        const result = await desktopStabilityTuning.applyWatchdogSysctl('softlockup_panic', 1, sensitiveAuth);
        if (result.success) this.showSuccess('softlockup_panic=1');
        else this.showError(result.error || 'Watchdog apply failed');
        continue;
      }
      if (answer === 's') {
        const result = await desktopStabilityTuning.setSystemdWatchdog('30s', '10min', sensitiveAuth);
        if (result.success) this.showSuccess('systemd watchdog drop-in written');
        else this.showError(result.error || 'systemd watchdog failed');
        continue;
      }
    }
  }

  async showPsi() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}📊 PSI — Pressure Stall Information${reset}`);
      console.log(`${dim}CPU/memory/I/O stall %, slices, Flatpak, triggers, kernel correlation.${reset}\n`);
      this.showLoading('Sampling PSI');

      let snap = null;
      try {
        snap = await psiService.getPsiSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`PSI unavailable: ${error.message}`);
      }

      const sys = snap?.system;
      if (sys) {
        console.log(`${bold}Live${reset} bottleneck=${sys.bottleneck ?? 'none'}`);
        for (const res of ['cpu', 'memory', 'io']) {
          const row = sys[res];
          const mark = row?.level === 'critical' ? 'critical' : row?.level === 'warning' ? 'warning' : 'healthy';
          const series = buildSparklineSeries(snap.history ?? [], res, 'some', 'avg10', 32);
          console.log(`  ${this.severityPrefix(mark)} ${res} some=${row?.some?.avg10?.toFixed?.(2) ?? '—'}% full=${row?.full?.avg10?.toFixed?.(2) ?? '—'}% ${renderSparkline(series, 20)}`);
        }
      }

      if (snap?.slices?.length) {
        console.log(`\n${bold}Slices${reset}`);
        for (const s of snap.slices) {
          console.log(`  ${this.severityPrefix(s.level ?? 'info')} ${s.label} mem some ${s.memory?.some?.avg10?.toFixed?.(2) ?? '—'}%`);
        }
      }

      if (snap?.flatpak?.length) {
        console.log(`\n${bold}Flatpak${reset}`);
        for (const a of snap.flatpak.slice(0, 5)) {
          console.log(`  ${a.appId ?? a.name} peak ${a.peakAvg10?.toFixed?.(2) ?? '—'}%`);
        }
      }

      if (snap?.anomalies?.length) {
        console.log(`\n${bold}Anomalies${reset}`);
        for (const a of snap.anomalies.slice(0, 4)) {
          console.log(`  ${this.severityPrefix(a.severity)} ${a.resource} ${a.metric} ${a.current.toFixed(1)}%`);
        }
      }

      if (snap?.kernelCorrelation?.length) {
        console.log(`\n${bold}Kernel correlation${reset}`);
        for (const e of snap.kernelCorrelation.slice(0, 4)) {
          console.log(`  [${e.kind}] ${e.message.slice(0, 80)}`);
        }
      }

      if (snap?.snapshots?.length) {
        console.log(`\n${bold}Snapshots${reset}`);
        for (const s of snap.snapshots.slice(0, 2)) {
          const top = s.topMemory?.[0];
          console.log(`  ${new Date(s.capturedAt).toLocaleString()} top mem: ${top?.name ?? '—'}`);
        }
      }

      console.log(`\n${dim}Commands: b baseline · d drop caches · o oomd kill · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'b') {
        await psiService.updateBaselineFromHistory();
        this.showSuccess('PSI baseline updated from history');
        continue;
      }
      if (answer === 'd') {
        const result = await psiTuning.applyRemediation('drop_caches', sensitiveAuth);
        if (result.success) this.showSuccess('Clean page caches dropped');
        else this.showError(result.error || 'drop_caches failed');
        continue;
      }
      if (answer === 'o') {
        const result = await psiTuning.applyRemediation('oomd_kill');
        if (result.success) this.showSuccess(`Terminated pid ${result.pid ?? 'candidate'}`);
        else this.showError(result.error || 'No killable candidate');
        continue;
      }
    }
  }

  async showHealth() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🩹 System Health${reset}`);
      console.log(`${dim}DNS cache, journal, USB, coredumps, SMART, packages, env, timers, kernel.${reset}\n`);
      this.showLoading('Sampling system health');

      let snap = null;
      try {
        snap = await systemHealth.getSystemHealthSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Health unavailable: ${error.message}`);
      }

      if (snap?.alerts?.length) {
        console.log(`${bold}Alerts${reset}`);
        for (const a of snap.alerts.slice(0, 8)) {
          console.log(`  ${this.severityPrefix('warning')} ${a}`);
        }
      }

      if (snap?.dns?.available) {
        const d = snap.dns;
        console.log(`\n${bold}DNS cache${reset}`);
        console.log(`  ${this.severityPrefix(d.slow ? 'warning' : 'healthy')} hit rate ${d.hitRatePct?.toFixed?.(1) ?? '—'}% · upstream ${d.upstreamCount ?? '—'}`);
        if (d.suggestion) console.log(`  ${dim}${d.suggestion}${reset}`);
      }

      if (snap?.journal) {
        const j = snap.journal;
        console.log(`\n${bold}Journal${reset}`);
        console.log(`  ${this.severityPrefix(j.level ?? 'info')} ${j.human ?? '—'} (SystemMaxUse=${j.conf?.systemMaxUse ?? 'default'})`);
      }

      if (snap?.usb?.devices?.length) {
        console.log(`\n${bold}USB autosuspend${reset}`);
        for (const u of snap.usb.devices.slice(0, 6)) {
          console.log(`  ${u.sysfsName} ${u.product ?? ''} · ${u.label}`);
        }
      }

      if (snap?.coredump) {
        console.log(`\n${bold}Coredumps${reset}`);
        console.log(`  ${snap.coredump.count} entries · ${snap.coredump.bytes != null ? formatBytes(snap.coredump.bytes) : '—'}`);
      }

      if (snap?.smart?.devices?.length) {
        console.log(`\n${bold}Disk health${reset}`);
        for (const d of snap.smart.devices.slice(0, 4)) {
          const extra = d.type === 'nvme' ? `wear ${d.percentageUsed ?? '—'}%` : `SMART ${d.health ?? '—'}`;
          console.log(`  ${this.severityPrefix(d.level)} ${d.device} ${extra}`);
        }
      }

      if (snap?.packages?.rows?.length) {
        console.log(`\n${bold}Package caches${reset}`);
        for (const r of snap.packages.rows) {
          const size = r.bytes != null ? formatBytes(r.bytes) : `${r.count ?? 0} items`;
          console.log(`  ${r.category}: ${size}`);
        }
      }

      if (snap?.environment?.waylandHints?.length) {
        console.log(`\n${bold}Env hints${reset}`);
        for (const h of snap.environment.waylandHints) console.log(`  ${this.severityPrefix('suggestion')} ${h}`);
      }

      if (snap?.locale?.issues?.length) {
        console.log(`\n${bold}Locale/time${reset}`);
        for (const i of snap.locale.issues) console.log(`  ${this.severityPrefix('warning')} ${i}`);
      }

      if (snap?.timerGantt?.collisions?.length) {
        console.log(`\n${bold}Timer collisions${reset}`);
        console.log(`  ${snap.timerGantt.collisions.length} clusters among ${snap.timerGantt.rawCount} timers`);
      }

      if (snap?.kernelRing?.messages?.length) {
        const matched = snap.kernelRing.messages.filter(m => m.match);
        if (matched.length) {
          console.log(`\n${bold}Kernel matches${reset}`);
          for (const m of matched.slice(0, 4)) {
            console.log(`  ${this.severityPrefix('warning')} ${m.match.fix}`);
          }
        }
      }

      if (snap?.deepMetrics) {
        console.log(`\n${bold}Deep tooling${reset}`);
        console.log(`  bpftrace=${snap.deepMetrics.bpftrace} perf=${snap.deepMetrics.perf} kpatch=${snap.deepMetrics.kpatch}`);
      }

      console.log(`\n${dim}Commands: v vacuum journal · p purge coredumps · m MOTD · c clean dnf · d DoT cloudflare · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'v') {
        const result = await systemHealthTuning.vacuumJournal('500M', sensitiveAuth);
        if (result.success) this.showSuccess('Journal vacuum complete');
        else this.showError(result.error || 'Vacuum failed');
        continue;
      }
      if (answer === 'p') {
        const result = await systemHealthTuning.purgeCoredumps(sensitiveAuth);
        if (result.success) this.showSuccess('Coredumps purged');
        else this.showError(result.error || 'Purge failed');
        continue;
      }
      if (answer === 'm' && snap?.motdPreview) {
        const result = await systemHealthTuning.installMotdScript(snap.motdPreview, sensitiveAuth);
        if (result.success) this.showSuccess(`MOTD installed: ${result.path ?? result.userCopy}`);
        else this.showError(result.error || 'MOTD failed');
        continue;
      }
      if (answer === 'c') {
        const result = await systemHealthTuning.cleanPackageCache('dnf', sensitiveAuth);
        if (result.success) this.showSuccess('DNF cache cleaned');
        else this.showError(result.error || 'Clean failed');
        continue;
      }
      if (answer === 'd') {
        const result = await systemHealthTuning.applyDnsOverTls('cloudflare', sensitiveAuth);
        if (result.success) this.showSuccess('DNS-over-TLS configured');
        else this.showError(result.error || 'DoT failed');
        continue;
      }
    }
  }

  async showAdvanced() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      const workload = unifiedConfig.getConfig().workload ?? 'desktop';
      console.log(`${bold}🔬 Advanced Tuning${reset}`);
      console.log(`${dim}Workload: ${workload} · THP, NUMA, realtime sched, modules, I/O, TCP, RPS${reset}\n`);
      this.showLoading('Sampling advanced tuning');

      let snapshot = null;
      try {
        snapshot = await advancedTuning.getAdvancedTuningSnapshot({ workload });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Advanced tuning unavailable: ${error.message}`);
      }

      if (snapshot?.realtime?.processes?.length) {
        console.log(`${bold}Realtime / audio${reset}`);
        for (const proc of snapshot.realtime.processes.slice(0, 6)) {
          const level = proc.policyName === 'SCHED_FIFO' ? 'healthy' : 'warning';
          const rec = proc.recommendation?.command ? ` → ${proc.recommendation.command}` : '';
          console.log(`  ${this.severityPrefix(level)} ${proc.comm} (pid ${proc.pid}) ${proc.policyName}${rec}`);
        }
      } else if (snapshot) {
        console.log(`${bold}Realtime / audio${reset}`);
        console.log(`  ${dim}No PipeWire/JACK/DAW processes detected${reset}`);
      }

      if (snapshot?.thp?.state) {
        const thp = snapshot.thp;
        const rec = thp.recommended ?? {};
        const level = thp.state.policy === rec.policy ? 'healthy' : 'warning';
        console.log(`\n${bold}Transparent Huge Pages${reset}`);
        console.log(`  ${this.severityPrefix(level)} policy ${thp.state.policy} · defrag ${thp.state.defragPolicy ?? '—'}`);
        console.log(`  recommended ${rec.policy ?? '—'} — ${rec.reason ?? ''}`);
      }

      if (snapshot?.numa) {
        console.log(`\n${bold}NUMA${reset}`);
        if (!snapshot.numa.relevant) {
          console.log(`  ${this.severityPrefix('info')} single-node CPU — panel hidden on Barcelo-class APUs`);
        } else {
          for (const node of (snapshot.numa.nodes ?? []).slice(0, 4)) {
            console.log(`  ${node.line ?? ''}`);
          }
        }
      }

      if (snapshot?.modules?.suggestions?.length) {
        console.log(`\n${bold}Module blacklist hints${reset}`);
        for (const row of snapshot.modules.suggestions.slice(0, 5)) {
          console.log(`  ${this.severityPrefix('suggestion')} ${row.module}: ${row.grubParam}`);
        }
      }

      if (snapshot?.blockIo?.devices?.length) {
        console.log(`\n${bold}Block I/O${reset}`);
        const spark = renderSparkline(
          (snapshot.blockIo.latency ?? []).map(s => s.avgQueueLatencyMs).filter(Number.isFinite),
          28
        );
        if (spark.trim()) console.log(`  q-lat ${spark}`);
        for (const dev of snapshot.blockIo.devices.slice(0, 4)) {
          const rec = dev.recommendation;
          console.log(`  ${dev.name} (${dev.class}) sched=${dev.scheduler ?? '—'} → ${rec?.scheduler ?? '—'}`);
        }
      }

      if (snapshot?.tcp) {
        console.log(`\n${bold}TCP congestion${reset}`);
        console.log(`  active ${snapshot.tcp.current ?? '—'}`);
        for (const row of (snapshot.tcp.ranked ?? []).slice(0, 4)) {
          const level = row.algorithm === snapshot.tcp.recommended ? 'healthy' : 'info';
          console.log(`  ${this.severityPrefix(level)} ${row.algorithm} RTT ${row.rttMs?.toFixed?.(1) ?? '—'}ms ~${row.throughputMbps ?? '—'} Mbps`);
        }
        if (snapshot.tcp.note) console.log(`  ${dim}${snapshot.tcp.note}${reset}`);
      }

      if (snapshot?.rps?.interfaces?.length) {
        console.log(`\n${bold}RPS / IRQ hints${reset}`);
        for (const iface of snapshot.rps.interfaces.slice(0, 3)) {
          console.log(`  ${iface.iface}: ${iface.recommendation?.note ?? ''}`);
        }
      }

      if (snapshot?.tiered?.hints?.length) {
        console.log(`\n${bold}Tiered storage${reset}`);
        for (const hint of snapshot.tiered.hints) {
          console.log(`  ${hint.tech}: ${hint.note}`);
        }
      }

      if (snapshot?.kernelHz) {
        const hz = snapshot.kernelHz;
        const level = hz.recommendation === 'desktop' ? 'healthy' : 'info';
        console.log(`\n${bold}Kernel HZ${reset}`);
        console.log(`  ${this.severityPrefix(level)} CONFIG_HZ ≈ ${hz.hz ?? 'unknown'} · nohz_full ${hz.nohzFull ? 'on' : 'off'}`);
      }

      console.log(`\n${dim}Commands: w workload · a apply THP · c apply TCP · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'w') {
        const wl = (await this.ask('Workload (desktop/audio/realtime/database/vm/server): ')).toLowerCase();
        const valid = new Set(['desktop', 'audio', 'realtime', 'database', 'vm', 'server']);
        if (valid.has(wl)) {
          await unifiedConfig.saveConfig({ workload: wl });
          this.showSuccess(`Workload set to ${wl}`);
        } else {
          this.showWarning('Unknown workload');
        }
        continue;
      }
      if (answer === 'a' && snapshot?.thp?.recommended?.policy) {
        const result = await advancedTuning.applyThpPolicy(snapshot.thp.recommended.policy, sensitiveAuth);
        if (result.success) this.showSuccess(`THP policy → ${snapshot.thp.recommended.policy}`);
        else this.showError(result.error || 'THP apply failed');
        continue;
      }
      if (answer === 'c' && snapshot?.tcp?.recommended) {
        const result = await advancedTuning.applyTcpCongestion(snapshot.tcp.recommended);
        if (result.success) this.showSuccess(`TCP congestion → ${snapshot.tcp.recommended}`);
        else this.showError(result.error || 'TCP apply failed');
        continue;
      }
    }
  }

  async showGovernance() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}⚖ Process & Resource Governance${reset}`);
      console.log(`${dim}Impact ranking, cgroup limits, Flatpak sandboxes, audit/SELinux overhead.${reset}\n`);
      this.showLoading('Sampling governance');

      let snapshot = null;
      let snapshots = [];
      try {
        [snapshot, snapshots] = await Promise.all([
          governance.getGovernanceSnapshot(),
          configSnapshots.listSnapshots(),
        ]);
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Governance unavailable: ${error.message}`);
      }

      const ranked = snapshot?.processes?.ranked ?? [];
      if (ranked.length) {
        console.log(`${bold}Process impact (top 12)${reset}`);
        ranked.slice(0, 12).forEach((proc, idx) => {
          const tax = proc.hiddenTax ? ` ${warning}hidden-tax${reset}` : '';
          console.log(
            `${String(idx + 1).padStart(2)}. ${proc.name.substring(0, 18).padEnd(18)} ` +
            `${dim}pid${reset} ${String(proc.pid).padStart(6)} ` +
            `${dim}impact${reset} ${(proc.impactScore?.toFixed?.(1) ?? '—').padStart(5)} ` +
            `${dim}cpu${reset} ${proc.cpu?.toFixed?.(1) ?? '—'}%${tax}`
          );
        });
      } else {
        console.log(`${dim}No process impact data.${reset}`);
      }

      const flatpak = snapshot?.flatpak?.running ?? [];
      if (flatpak.length) {
        console.log(`\n${bold}Flatpak sandboxes${reset}`);
        flatpak.slice(0, 6).forEach(app => {
          console.log(`  ${app.appId}: ${formatBytes(app.memoryBytes)} · impact ${app.impactScore?.toFixed?.(1) ?? '—'}`);
        });
      }

      const audit = snapshot?.security?.audit;
      const selinux = snapshot?.security?.selinux;
      console.log(`\n${bold}Security / performance${reset}`);
      if (audit) {
        console.log(`  auditd: ${audit.active ? 'active' : 'inactive'}${audit.cpuPercent != null ? ` · ${audit.cpuPercent.toFixed(1)}% CPU` : ''}`);
        for (const hint of (audit.assessment?.suggestions ?? []).slice(0, 2)) {
          console.log(`  ${dim}audit tip:${reset} ${hint}`);
        }
      }
      if (selinux) {
        console.log(`  SELinux: ${selinux.mode} · ${selinux.denialsPerHour?.toFixed?.(0) ?? 0} denials/h`);
        for (const hint of (selinux.assessment?.suggestions ?? []).slice(0, 2)) {
          console.log(`  ${dim}selinux tip:${reset} ${hint}`);
        }
      }

      if (snapshots.length) {
        console.log(`\n${bold}Config snapshots${reset}`);
        snapshots.slice(0, 4).forEach((snap, idx) => {
          console.log(`  ${idx + 1}. ${new Date(snap.capturedAt).toLocaleString()} — ${snap.label ?? snap.id}`);
        });
      }

      console.log(`\n${dim}Commands: <n> limit process · b benchmark · h health report · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'b') {
        this.showLoading('Running stress-ng quick benchmark');
        try {
          const result = await benchmarkService.runQuickSuite('tui');
          this.clearLoading();
          if (result.available) {
            const cmp = result.comparison;
            const delta = cmp?.deltaPct != null ? ` (${cmp.deltaPct >= 0 ? '+' : ''}${cmp.deltaPct.toFixed(1)}% vs previous)` : '';
            this.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
          } else {
            this.showWarning(result.note || 'stress-ng not available');
          }
        } catch (error) {
          this.clearLoading();
          this.showError(`Benchmark failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'h') {
        try {
          const [stats, extendedStats, findings, intelligence, govSnap, snapList, profileKey] = await Promise.all([
            monitor.getSystemStats(),
            monitor.getExtendedStats(),
            diagnosis.getFindings(),
            systemIntelligence.getSystemIntelligence({ recordSnapshot: false }),
            governance.getGovernanceSnapshot(),
            configSnapshots.listSnapshots(),
            Promise.resolve(tuning.getCurrentProfileKey()),
          ]);
          const markdown = buildHealthReportMarkdown({
            stats,
            extendedStats,
            findings,
            intelligence,
            governance: govSnap,
            snapshots: snapList,
            profileKey,
          });
          const reportPath = path.join(CONFIG_DIR, `health-report-${Date.now()}.md`);
          await fs.writeFile(reportPath, markdown, 'utf8');
          this.showSuccess(`Health report written: ${reportPath}`);
        } catch (error) {
          this.showError(`Report failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }

      const procIndex = parseInt(answer, 10) - 1;
      const proc = ranked[procIndex];
      if (proc) {
        const cpuAnswer = await this.ask(`${dim}CPU cores limit (e.g. 2, blank=skip): ${reset}`);
        const memAnswer = await this.ask(`${dim}Memory MB limit (e.g. 4096, blank=skip): ${reset}`);
        const cpuCores = cpuAnswer.trim() ? Number.parseFloat(cpuAnswer) : null;
        const memoryMb = memAnswer.trim() ? Number.parseInt(memAnswer, 10) : null;
        await configSnapshots.captureState(`pre-cgroup:${proc.pid}`).catch(() => {});
        const result = await cgroupLimits.applyProcessLimits(proc.pid, { cpuCores, memoryMb });
        if (result.success) {
          this.showSuccess(`Limits applied to ${proc.name} (pid ${proc.pid})`);
        } else {
          this.showError(result.error || 'Failed to apply limits');
        }
        await this.delay(1200);
        continue;
      }

    }
  }

  async showFirmware() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}📦 Firmware & Platform${reset}`);
      console.log(`${dim}fwupd/LVFS, policies, OEM channel, battery, adaptive thermal.${reset}\n`);
      this.showLoading('Sampling firmware');

      let snapshot = null;
      try {
        snapshot = await firmwareService.getFirmwareDashboard();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Firmware unavailable: ${error.message}`);
      }

      const timer = snapshot?.fwupd?.refreshTimer;
      console.log(`${bold}fwupd${reset}`);
      console.log(`  refresh.timer: ${timer?.enabled ? 'enabled' : 'disabled'}`);
      const devices = (snapshot?.devices ?? []).filter(d => d.updatable || d.internal).slice(0, 10);
      for (const dev of devices) {
        console.log(`  ${dev.name.substring(0, 28).padEnd(28)} ${dev.version ?? '—'} [${dev.category}]`);
      }

      const updates = snapshot?.fwupd?.updates ?? [];
      if (updates.length) {
        console.log(`\n${bold}Updates${reset}`);
        updates.forEach((up, idx) => {
          console.log(`  ${idx + 1}. ${up.updateName ?? up.name} → ${up.updateVersion ?? '—'} [${up.policy?.action ?? 'notify'}]`);
        });
      }

      const policies = snapshot?.policies;
      if (policies && Object.keys(policies).length) {
        console.log(`\n${bold}Policies${reset}`);
        for (const [cat, action] of Object.entries(policies).slice(0, 8)) {
          console.log(`  ${cat.padEnd(16)} ${action}`);
        }
      }

      const oem = snapshot?.oem;
      console.log(`\n${bold}OEM${reset}`);
      console.log(`  ${oem?.dmi?.sys_vendor ?? '—'} ${oem?.dmi?.product_name ?? ''} · BIOS ${oem?.lvfsBiosVersion ?? '—'}`);
      if (oem?.channel?.supportUrl) console.log(`  ${oem.channel.supportUrl}`);

      const nvidia = snapshot?.nvidia;
      if (nvidia?.available) {
        console.log(`\n${bold}NVIDIA${reset}`);
        console.log(`  GSP ${nvidia.gsp?.gspVersion ?? '—'} · VBIOS ${nvidia.vbios ?? '—'}`);
      }

      const dockPeriph = snapshot?.dockPeripheral ?? {};
      const dockCount = (dockPeriph.dock ?? []).length + (dockPeriph.peripheral ?? []).length;
      if (dockCount) {
        console.log(`\n${bold}Dock / peripherals${reset}`);
        for (const d of [...(dockPeriph.dock ?? []), ...(dockPeriph.peripheral ?? [])].slice(0, 5)) {
          console.log(`  ${d.name.substring(0, 28).padEnd(28)} ${d.version ?? '—'} [${d.category}]`);
        }
      }

      const platform = snapshot?.platform;
      const bat = platform?.battery?.supplies?.[0];
      console.log(`\n${bold}Platform${reset}`);
      console.log(`  battery ${bat?.capacityPercent ?? '—'}% · conservation ${bat?.conservationMode ?? '—'}`);
      const adaptive = platform?.adaptive;
      console.log(`  thermal headroom ${adaptive?.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C`);
      if (adaptive?.ryzenadjError) console.log(`  ${warning}${adaptive.ryzenadjError}${reset}`);
      const hybrid = platform?.hybrid;
      if (hybrid?.hybridCapable) {
        console.log(`  hybrid AMD+NVIDIA · PRIME ${hybrid.primeOffload ?? 'default'}`);
      }
      const psu = platform?.psu;
      if (psu?.totalW != null) {
        console.log(`  PSU est. ${psu.totalW.toFixed(0)} W (${psu.loadPct?.toFixed?.(0) ?? '—'}% · ${psu.efficiencyBand})`);
      }
      const degraded = (platform?.pci?.links ?? []).filter(l => l.degraded);
      if (platform?.pci?.links?.length) {
        console.log(`  PCIe ${platform.pci.links.map(l => `${l.slot} x${l.currentWidth ?? '?'}`).join(', ')}`);
        if (degraded.length) console.log(`  ${warning}PCIe lane degradation: ${degraded.map(l => l.slot).join(', ')}${reset}`);
      }
      const fans = platform?.fans?.fans ?? [];
      if (fans.length) {
        console.log(`  fans ${fans.slice(0, 3).map(f => `${f.name}#${f.fan} ${f.rpm}rpm`).join(' · ')}`);
      }

      const validation = snapshot?.validation;
      if (validation?.available) {
        console.log(`\n${bold}Validation${reset}`);
        console.log(`  regressions ${validation.regressions?.length ?? 0}`);
      }

      const staging = snapshot?.staging?.queue ?? [];
      if (staging.length) {
        console.log(`\n${bold}Staged${reset} (${staging.length})`);
        staging.slice(0, 5).forEach(s => {
          const ok = s.schedule?.ok ? 'ready' : (s.schedule?.reasons?.[0] ?? 'blocked');
          console.log(`  ${s.name.substring(0, 24).padEnd(24)} [${s.category}] ${ok}`);
        });
      }

      console.log(`\n${dim}Commands: e enable refresh · s stage · p pre-validate · o post-validate · b80 battery · # apply update · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'e') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await firmwareService.enableRefreshTimer(sensitiveAuth);
          if (result.success) this.showSuccess('fwupd-refresh.timer enabled');
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 's') {
        if (updates.length) {
          const extended = await monitor.getExtendedStats();
          const battery = await platformService.getBatteryHealth();
          await firmwareStaging.stageDevices(
            updates,
            { onAc: extended?.battery?.status !== 'Discharging', batteryPercent: battery.supplies?.[0]?.capacityPercent }
          );
          this.showSuccess(`Staged ${updates.length} update(s)`);
        } else this.showWarning('No updates to stage');
        await this.delay(1200);
        continue;
      }

      if (answer === 'p') {
        await firmwareValidation.captureBaseline('pre');
        this.showSuccess('Pre-update baseline captured');
        await this.delay(1200);
        continue;
      }

      if (answer === 'o') {
        await firmwareValidation.captureBaseline('post');
        this.showSuccess('Post-update baseline captured');
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('b')) {
        const pct = Number.parseInt(answer.slice(1), 10) || Number.parseInt(
          (await this.ask(`${dim}Charge threshold (40-100): ${reset}`)).trim(), 10
        );
        if (Number.isFinite(pct)) {
          const result = await platformService.setBatteryChargeThreshold(pct);
          if (result.success) this.showSuccess(`Battery threshold set (${result.via ?? 'sysfs'})`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      const upIdx = parseInt(answer, 10) - 1;
      if (updates[upIdx]) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await firmwareService.applyFwupdDevice(updates[upIdx].id, sensitiveAuth);
          if (result.success) this.showSuccess('Firmware update started');
          else this.showError(result.error || 'Update failed');
        }
        await this.delay(1200);
        continue;
      }
    }
  }

  async showSystemOps() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}⚙ System Administration${reset}`);
      console.log(`${dim}Packages, systemd security, timers, cron, /etc/ config, desktop.${reset}\n`);
      this.showLoading('Sampling system ops');

      let snapshot = null;
      try {
        snapshot = await systemOps.getSystemOpsSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`System ops unavailable: ${error.message}`);
      }

      const pred = snapshot?.packages?.prediction;
      console.log(`${bold}Package boot impact${reset}`);
      console.log(`  pending ${pred?.packageCount ?? 0} · Δboot ~${pred?.estimatedBootDeltaSec?.toFixed?.(1) ?? '—'}s`);
      for (const w of (pred?.warnings ?? []).slice(0, 3)) console.log(`  ${warning}${w}${reset}`);

      const security = snapshot?.systemd?.security?.services ?? [];
      console.log(`\n${bold}Security audit${reset} (top exposure)`);
      for (const s of security.slice(0, 8)) {
        console.log(`  ${s.unit.padEnd(32)} ${String(s.exposure).padStart(4)} ${s.predicate}`);
      }
      const mac = snapshot?.systemd?.mac;
      console.log(`  MAC: ${mac?.mac?.mac ?? 'none'} — ${(mac?.hardeningNote ?? '').slice(0, 70)}`);

      const timers = snapshot?.systemd?.timers?.optimization?.collisions ?? [];
      if (timers.length) {
        console.log(`\n${bold}Timer collisions${reset}`);
        timers.slice(0, 3).forEach(c => console.log(`  ${c.slot}: ${c.units.join(', ')}`));
      }

      const cron = snapshot?.cron?.entries ?? [];
      if (cron.length) {
        console.log(`\n${bold}Cron entries${reset} (${cron.length})`);
        cron.slice(0, 5).forEach((c, idx) => console.log(`  ${idx + 1}. ${c.schedule} ${c.command.slice(0, 40)}`));
      }

      const backend = snapshot?.bootBackend;
      console.log(`\n${bold}Kernel params${reset} · ${backend?.backend ?? '—'} (${backend?.distroFamily ?? ''})`);
      for (const p of (snapshot?.kernelParams ?? []).slice(0, 6)) {
        console.log(`  ${p.key.padEnd(36)} ${p.category} · ${p.source}`);
      }

      const desktop = snapshot?.desktop;
      console.log(`\n${bold}Desktop${reset}`);
      console.log(`  autostart ${desktop?.autostart?.enabledCount ?? 0} · ${desktop?.wayland?.sessionType ?? ''} · flatpak ${desktop?.flatpak?.count ?? 0}`);

      const boot = snapshot?.bootOptimization;
      console.log(`\n${bold}Boot / initramfs${reset}`);
      console.log(`  omit ${boot?.omitModules?.length ?? 0} modules · est −${boot?.estimatedInitrdSavingsSec?.toFixed?.(1) ?? '—'}s`);
      console.log(`  initrd ${boot?.initrd?.sizeMb?.toFixed?.(1) ?? '—'} MiB · microcode ${boot?.microcode?.ok ? 'ok' : 'check'}`);
      console.log(`  hostonly: ${boot?.hostonly?.recommendation ?? '—'}`);
      console.log(`  compression: ${boot?.compressionPareto?.recommended?.label ?? '—'}`);

      const kTune = snapshot?.kernelTuning;
      console.log(`\n${bold}Kernel tuning${reset}`);
      console.log(`  preempt ${kTune?.config?.preemption?.id ?? '—'} → recommend ${kTune?.config?.recommended?.id ?? '—'}`);
      for (const s of (kTune?.schedulers ?? []).slice(0, 4)) {
        console.log(`  ${s.key.padEnd(30)} ${s.current ?? '—'}`);
      }
      console.log(`  kconfig next ${kTune?.kconfigTune?.plan?.next?.key ?? '—'}`);

      console.log(`\n${dim}Commands: d dracut conf · i regen initrd · t kconfig benchmark · c etc · h# harden · m# cron · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'c') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await etcConfig.commitEtcSnapshot('tui', sensitiveAuth);
          if (result.success) this.showSuccess(`Etc snapshot: ${result.copied} files`);
          else this.showError(result.error || 'Commit failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'd') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await dracutTuning.applyOptimizedConf(sensitiveAuth);
          if (result.success) this.showSuccess(`Dracut config: ${result.omitCount} modules omitted`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'i') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await dracutTuning.regenerateInitramfs(sensitiveAuth);
          if (result.success) this.showSuccess(`Initramfs regen for ${result.kernel}`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 't') {
        const result = await kernelTuning.runKconfigTuneStep('tui-kconfig-tune');
        this.showSuccess(`Kconfig tune score ${result.run?.score ?? '—'} · next ${result.plan?.next?.key ?? ''}`);
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('h')) {
        const idx = Number.parseInt(answer.slice(1), 10) - 1;
        const unit = security[idx]?.unit;
        if (unit) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (auth.ok) {
            const result = await systemdHardening.applyOverride(unit, sensitiveAuth);
            if (result.success) this.showSuccess(`Hardening drop-in: ${result.path}`);
            else this.showError(result.error || 'Failed');
          }
        }
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('m')) {
        const idx = Number.parseInt(answer.slice(1), 10) - 1;
        const entry = cron[idx];
        if (entry) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (auth.ok) {
            const result = await cronMigration.applyMigration(entry.id, sensitiveAuth);
            if (result.success) this.showSuccess(`Migrated to ${result.timerPath}`);
            else this.showError(result.error || 'Failed');
          }
        }
        await this.delay(1200);
        continue;
      }
    }
  }

  async showAmd() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}🔴 AMD CPU/APU/GPU${reset}`);
      console.log(`${dim}RyzenAdj, amdgpu telemetry, P-State, ROCm, AGESA, firmware.${reset}\n`);
      this.showLoading('Sampling AMD telemetry');

      let snapshot = null;
      try {
        snapshot = await amdService.getAmdSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`AMD unavailable: ${error.message}`);
      }

      const hw = snapshot?.hardware ?? {};
      console.log(`${bold}Hardware${reset}`);
      console.log(`  ${hw.modelName ?? '—'} · ${hw.family ?? '—'}${hw.apu ? ' APU' : ''}`);

      const r = snapshot?.ryzenadj;
      console.log(`\n${bold}RyzenAdj${reset}`);
      if (!r?.available) {
        console.log(`  ${dim}ryzenadj not installed (sudo dnf install ryzenadj)${reset}`);
      } else if (r.info?.rawAvailable) {
        const i = r.info;
        console.log(`  STAPM ${i.stapmValueMw ?? '—'}/${i.stapmLimitMw ?? '—'} mW · tCTL ${i.tctlValueC ?? '—'}/${i.tctlLimitC ?? '—'}°C`);
      }

      const scenario = snapshot?.scenario;
      if (scenario) {
        console.log(`\n${bold}Scenario${reset}`);
        console.log(`  ${scenario.reason} → ${scenario.profile?.label ?? scenario.profileId}`);
      }

      const pstate = snapshot?.pstate;
      console.log(`\n${bold}AMD P-State${reset}`);
      console.log(`  status ${pstate?.status ?? '—'} · boot param ${pstate?.bootParam ?? '—'}`);

      const gpu = snapshot?.gpu?.devices ?? [];
      if (gpu.length) {
        console.log(`\n${bold}AMDGPU${reset}`);
        gpu.forEach(dev => {
          console.log(
            `  ${dev.card} ${dev.vbios ?? ''} · ${dev.busyPercent ?? '—'}% · ` +
            `${dev.powerW != null ? `${dev.powerW.toFixed(1)}W` : '—'} · ` +
            `edge ${dev.edgeTempC?.toFixed?.(0) ?? '—'}°C · DPM ${dev.dpmLevel ?? '—'}`
          );
        });
      }

      const fw = snapshot?.firmware;
      if (fw?.rebootRecommended) {
        console.log(`\n${warning}⚠ linux-firmware update may need reboot to load new amdgpu blobs${reset}`);
      }

      const rocm = snapshot?.rocm;
      if (rocm?.available && rocm.parsed) {
        console.log(`\n${bold}ROCm${reset}`);
        console.log(`  GPU ${rocm.parsed.gpuUsePct ?? '—'}% · ${rocm.parsed.powerW ?? '—'} W · VRAM ${rocm.parsed.vramPct ?? '—'}%`);
      }

      const agesa = snapshot?.agesa;
      console.log(`\n${bold}AGESA / BIOS${reset}`);
      console.log(`  ${agesa?.version ?? '—'} (${agesa?.source ?? '—'})`);
      for (const issue of (agesa?.issues ?? []).slice(0, 2)) {
        console.log(`  ${dim}note:${reset} ${issue.note}`);
      }

      const ifab = snapshot?.infinityFabric;
      if (ifab?.infinityFabricMhz != null || ifab?.memoryClockMhz != null) {
        console.log(`\n${bold}Infinity Fabric${reset}`);
        console.log(`  IF ${ifab.infinityFabricMhz ?? '—'} MHz · MEM ${ifab.memoryClockMhz ?? '—'} MHz`);
      }

      console.log(`\n${dim}Commands: g gaming · b battery · c compile · s scenario · p active|passive|guided · d auto|low|high DPM · t stress · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const profileMap = { g: 'gaming', b: 'battery', c: 'compile' };
      if (profileMap[answer]) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth.ok) {
          this.showWarning('Authentication cancelled');
          await this.delay(800);
          continue;
        }
        const result = await ryzenadjService.applyProfile(profileMap[answer], sensitiveAuth);
        if (result.success) this.showSuccess(`Applied ${profileMap[answer]} profile`);
        else this.showError(result.error || 'RyzenAdj failed');
        await this.delay(1200);
        continue;
      }

      if (answer === 's' && scenario?.profileId) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth.ok) {
          this.showWarning('Authentication cancelled');
          await this.delay(800);
          continue;
        }
        const result = await ryzenadjService.applyProfile(scenario.profileId, sensitiveAuth);
        if (result.success) this.showSuccess(`Applied scenario profile ${scenario.profileId}`);
        else this.showError(result.error || 'RyzenAdj failed');
        await this.delay(1200);
        continue;
      }

      if (['active', 'passive', 'guided'].includes(answer) || answer === 'p') {
        const mode = answer === 'p'
          ? (await this.ask(`${dim}Mode (active/passive/guided): ${reset}`)).trim().toLowerCase()
          : answer;
        if (['active', 'passive', 'guided'].includes(mode)) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (!auth.ok) {
            this.showWarning('Authentication cancelled');
            await this.delay(800);
            continue;
          }
          const result = await applyKernelParam('amd_pstate', mode, sensitiveAuth);
          if (result.success) this.showSuccess(`amd_pstate=${mode} queued — reboot required`);
          else this.showError(result.stderr || 'grubby failed');
          await this.delay(1200);
        }
        continue;
      }

      if (['auto', 'low', 'high'].includes(answer) || answer === 'd') {
        const level = answer === 'd'
          ? (await this.ask(`${dim}DPM level (auto/low/high): ${reset}`)).trim().toLowerCase()
          : answer;
        const card = gpu[0]?.card;
        if (card && ['auto', 'low', 'high'].includes(level)) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (!auth.ok) {
            this.showWarning('Authentication cancelled');
            await this.delay(800);
            continue;
          }
          const result = await amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
          if (result.success) this.showSuccess(`Set ${card} DPM to ${level}`);
          else this.showError(result.error || 'DPM write failed');
          await this.delay(1200);
        }
        continue;
      }

      if (answer === 't') {
        try {
          const result = await benchmarkService.runQuickSuite('amd-tui');
          if (result.available) {
            const cmp = result.comparison;
            const delta = cmp?.deltaPct != null ? ` (${cmp.deltaPct >= 0 ? '+' : ''}${cmp.deltaPct.toFixed(1)}%)` : '';
            this.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
          } else {
            this.showWarning(result.note || 'stress-ng unavailable');
          }
        } catch (error) {
          this.showError(`Benchmark failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }
    }
  }

  async showKernelParams() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}⚙ Kernel Parameter Manager${reset}`);
      console.log(`${dim}Manage known kernel command-line parameters via grubby. Changes take effect after reboot.${reset}\n`);

      const cmdline = await readCurrentCmdline();
      KNOWN_KERNEL_PARAMS.forEach((param, idx) => {
        const value = parseCmdlineValue(cmdline.booted, param.key);
        console.log(`${String(idx + 1).padStart(2)}. ${param.label.padEnd(45)} ${dim}=${reset} ${value ?? dim + 'unset' + reset}`);
      });

      console.log(`\n${dim}Commands: <number> change · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      const index = parseInt(answer, 10) - 1;
      const param = KNOWN_KERNEL_PARAMS[index];
      if (!param) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }

      const cmdlineNow = await readCurrentCmdline();
      const currentValue = parseCmdlineValue(cmdlineNow.booted, param.key);
      const newValueInput = (await this.ask(
        `${param.label} (${param.valueHint})\nCurrent: ${currentValue ?? 'unset'}\nNew value (blank to remove): `
      )).trim();
      const nextValue = newValueInput.length === 0 ? null : newValueInput;

      const result = await runSensitiveActionFlow(
        this,
        sensitiveAuth,
        {
          title: `Change ${param.label}`,
          dryRunLines: [
            `${dim}${param.effect}${this.theme.reset}`,
            `Current: ${currentValue ?? 'unset'}`,
            `Proposed: ${nextValue ?? 'unset'}`,
            `${this.theme.warning}Changes take effect after your next reboot.${this.theme.reset}`
          ],
          dangerLines: [param.sideEffects, `${dim}This modifies your kernel boot configuration via grubby.${this.theme.reset}`],
          actionLabel: 'Applying change'
        },
        () => applyKernelParam(param.key, nextValue, sensitiveAuth)
      );

      if (result.cancelledByUser) continue;
      if (result.success) {
        this.reportResult(result, 'Kernel parameter updated (effective after reboot)');
      } else {
        this.showError(`Failed to update kernel parameter: ${result.error || result.stderr}`);
      }
      await this.pause();
    }
  }

  async showDependencies() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, danger } = this.theme;
      console.log(`${bold}🧩 Dependencies${reset}`);
      console.log(`${dim}Optional helpers this app can use for safer privileged actions.${reset}\n`);

      for (const dep of KNOWN_DEPENDENCIES) {
        const status = await dependencyService.checkDependency(dep.id);
        const marker = status.installed ? `${success}[installed]${reset}` : `${dim}[not installed]${reset}`;
        console.log(`${marker} ${dep.label} ${dim}— ${dep.description}${reset}`);
      }

      const dnfAvailable = await dependencyService.isDnfAvailable();
      if (!dnfAvailable) {
        console.log(`\n${danger}dnf is not available on this system — install/remove is unsupported here.${reset}`);
      }

      console.log(`\n${dim}Commands: i install · r reinstall · x remove · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (!['i', 'r', 'x'].includes(answer)) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!dnfAvailable) {
        this.showWarning('dnf is not available on this system.');
        await this.delay(800);
        continue;
      }

      const actionLabel = { i: 'install', r: 'reinstall', x: 'remove' }[answer];
      console.log(`\n${dim}This will run: pkexec dnf ${actionLabel} -y ksshaskpass${reset}`);
      const confirmAnswer = (await this.ask('Proceed? (y/N) ')).toLowerCase();
      if (confirmAnswer !== 'y') continue;

      const method = { i: 'installDependency', r: 'reinstallDependency', x: 'removeDependency' }[answer];
      const result = await dependencyService[method]('ksshaskpass');
      this.reportResult(result, `ksshaskpass ${actionLabel} ${result.success ? 'succeeded' : 'failed'}`);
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
