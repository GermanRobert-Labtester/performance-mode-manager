#!/usr/bin/env node

// Terminal UI Performance Mode Manager
import systemController from '../shared/system-controller.js';
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/core-profiles.js';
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
import { createRenderContext, joinHorizontal, padTo } from './monitor-render.js';
import { buildFieldBlocks } from './monitor-fields.js';
import { renderLayout, layoutOverhead } from './monitor-layouts.js';
import { enableMouse, disableMouse, isMouseSequence, parseClicks, hitTest } from './monitor-mouse.js';
import readline from 'readline';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CONFIG_FILE = path.join(CONFIG_DIR, 'tui-config.json');
const STATS_INTERVAL_MS = 2000;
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
    this.selectedProfile = 'balanced';
    this.running = true;
    this.services = [];
    this.processes = [];
    this.customServices = new Set();
    this.customProcesses = new Set();
    this.statsTimer = null;
    this.liveRedraw = false;
    this.liveRedrawTimer = null;
    this.monitorFields = Object.fromEntries(MONITOR_FIELD_IDS.map(id => [id, false]));
    this.extendedStats = null;
    this.rl = null;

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
    process.stdout.write(ALT_SCREEN_ENTER);
    this.clear();
    this.printHeader();
    console.log(`${this.theme.info}Loading system data...${this.theme.reset}`);
    await this.loadData();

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
      const config = JSON.parse(raw);
      if (config.theme && THEMES[config.theme]) {
        this.setTheme(config.theme);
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
    } catch (e) {
      // No config yet (or it's corrupt) — the defaults are fine.
    }
  }

  async saveConfig() {
    try {
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      await fs.writeFile(
        CONFIG_FILE,
        JSON.stringify({
          theme: this.themeKey,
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
          processView: this.processView
        }, null, 2)
      );
    } catch (e) {
      console.error(`${this.theme.error}Could not save config: ${e.message}${this.theme.reset}`);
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
    this.themeKey = key;
    this.theme = THEMES[key];
    this.progressBar.setTheme(this.theme);
    return true;
  }

  setDensity(density) {
    this.density = density;
    this.progressBar.width = BAR_WIDTH[density] ?? BAR_WIDTH.detailed;
  }

  // --- Data ------------------------------------------------------------------

  async loadData() {
    const [services, processes, stats] = await Promise.all([
      systemController.getServices(),
      systemController.getProcesses(),
      systemController.getSystemStats()
    ]);
    this.services = services;
    this.processes = processes;
    this.stats = stats;
  }

  startStatsLoop() {
    this.statsTimer = setInterval(async () => {
      try {
        this.stats = await systemController.getSystemStats();
      } catch (e) {
        // A transient stats read failure should not tear down the UI.
      }
    }, STATS_INTERVAL_MS);
    // Don't let the poller hold the event loop open at exit.
    this.statsTimer.unref?.();
  }

  shutdown() {
    if (this.hasShutDown) return;
    this.hasShutDown = true;
    this.running = false;
    if (this.statsTimer) clearInterval(this.statsTimer);
    if (this.liveRedrawTimer) clearInterval(this.liveRedrawTimer);
    this.rl?.close();
    // Leave the alternate screen before the goodbye message so it prints on
    // the shell's real buffer (which reappears exactly as it was before launch).
    process.stdout.write(ALT_SCREEN_EXIT);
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
    if (!this.liveRedraw) return;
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
    console.clear();
  }

  // The monitor needs to know exactly how many rows the header occupies to place
  // its clickable regions, so the header is built as lines and printed from them
  // rather than logged as one multi-line template.
  headerLines() {
    const { primary, bold, reset, dim } = this.theme;
    if (this.density === 'compact') {
      return [`${primary}${bold}⚡ Performance Mode Manager${reset} ${dim}· TUI${reset}`];
    }
    const box = [
      '╔════════════════════════════════════════════════════════════╗',
      '║     ⚡ Performance Mode Manager - Terminal Edition ⚡      ║',
      '║          System Performance Optimization CLI               ║',
      '╚════════════════════════════════════════════════════════════╝'
    ];
    return ['', ...box.map(line => `${primary}${bold}${line}${reset}`)];
  }

  printHeader() {
    this.headerLines().forEach(line => console.log(line));
  }

  printStats() {
    const { bold, dim, reset, accent, primary, warning } = this.theme;
    const { cpu, ram, gpu, power, temp } = this.stats;

    console.log(`${bold}📊 System Statistics${reset}`);
    console.log(this.progressBar.render(cpu, 100, 'CPU:  '));
    console.log(this.progressBar.render(ram, 100, 'RAM:  '));
    console.log(this.progressBar.render(gpu, 100, 'GPU:  '));

    // Power is only exposed on battery-backed hardware; desktops read 0.
    const powerText = power > 0 ? `${accent}${power.toFixed(2)}W${reset}` : `${dim}n/a${reset}`;
    const tempText = temp > 0
      ? `${formatTemp(temp)} ${temp.toFixed(1)}°C`
      : `${formatTemp(temp)} ${dim}n/a${reset}`;
    if (this.density === 'compact') {
      console.log(
        `${powerText} · ${tempText} · ${primary}${this.selectedProfile.toUpperCase()}${reset}` +
        ` · ${dim}${this.theme.name}${reset}`
      );
    } else {
      console.log(`${dim}─────────────────────────────────────${reset}`);
      console.log(`Power:          ${powerText}`);
      console.log(`Temp:           ${tempText}`);
      console.log(`Active Profile: ${primary}${this.selectedProfile.toUpperCase()}${reset}`);
      console.log(`Theme:          ${primary}${this.theme.name}${reset}`);
    }

    const customCount = this.customServices.size + this.customProcesses.size;
    if (customCount > 0) {
      console.log(
        `${warning}Custom selection: ${this.customServices.size} services, ` +
        `${this.customProcesses.size} processes${reset}`
      );
    }
  }

  printMenu() {
    const { bold, reset, dim } = this.theme;
    if (this.density === 'compact') {
      const parts = PROFILE_ORDER.map((key, idx) => {
        const marker = this.selectedProfile === key ? `${this.theme.success}●${reset}` : '';
        return `${idx + 1}${marker} ${PROFILES[key].name}`;
      });
      console.log(`\n${bold}${parts.join(`${dim} · ${reset}`)}${reset}`);
      console.log(
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · ` +
        `d Density · l Live:${this.liveRedraw ? 'on' : 'off'} · r Refresh · 0 Exit${reset}`
      );
      return;
    }
    console.log(`\n${bold}🎯 Profiles${reset}`);
    PROFILE_ORDER.forEach((key, idx) => {
      const profile = PROFILES[key];
      const marker = this.selectedProfile === key ? `${this.theme.success}●${reset}` : ' ';
      console.log(`${marker} ${idx + 1}. ${profile.icon}  ${profile.name} ${dim}— ${profile.description}${reset}`);
    });

    console.log(`\n${bold}🔧 Tools${reset}`);
    console.log(`  6. ⚙️  Custom Mode (pick services/processes)`);
    console.log(`  7. 📋 View Services`);
    console.log(`  8. 💻 View Processes`);
    console.log(`  9. 🎨 Theme Settings`);
    console.log(`  m. 🌡️  System Monitor (temps, per-core CPU, disk, network...)`);
    console.log(`  d. 📐 Density: ${this.density} (toggle compact/detailed)`);
    console.log(`  l. 🔴 Live redraw: ${this.liveRedraw ? 'ON' : 'off'} (toggle)`);
    console.log(`  r. 🔄 Refresh data`);
    console.log(`  0. 🚪 Exit`);
  }

  // --- Input helpers ---------------------------------------------------------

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
        resolve(value);
      };
      const onClose = () => {
        this.running = false;
        finish('');
      };

      this.rl.once('close', onClose);
      this.rl.question(prompt, answer => finish(answer.trim()));
    });
  }

  // The old build printed "Press Enter to continue..." and then immediately
  // redrew the menu, so these screens were never actually readable.
  async pause() {
    await this.ask(`\n${this.theme.dim}Press Enter to continue...${this.theme.reset}`);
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
      case '6': await this.showCustomMode(); break;
      case '7': await this.showServices(); break;
      case '8': await this.showProcesses(); break;
      case '9': await this.showThemeSettings(); break;
      case 'm': await this.showSystemMonitor(); break;
      case 'd':
        this.setDensity(this.density === 'compact' ? 'detailed' : 'compact');
        await this.saveConfig();
        break;
      case 'l':
        this.liveRedraw = !this.liveRedraw;
        this.applyLiveRedrawState();
        await this.saveConfig();
        break;
      case 'r':
        console.log(`${this.theme.info}Refreshing...${this.theme.reset}`);
        await this.loadData();
        break;
      case '0':
      case 'q':
        this.shutdown();
        break;
      default:
        if (normalized !== '') {
          console.log(`${this.theme.error}Unknown option: ${choice}${this.theme.reset}`);
          await this.delay(800);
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

    const profile = PROFILES[profileKey];
    const { bold, reset, warning, danger, dim } = this.theme;

    console.log(`\n${warning}${bold}⚠  ${confirmInfo.title || profile?.name}${reset}`);
    console.log(`${dim}${confirmInfo.summary}${reset}\n`);
    console.log(`${bold}What will happen:${reset}`);
    confirmInfo.actions.forEach(action => console.log(`  ${dim}•${reset} ${action}`));
    if (confirmInfo.risks?.length) {
      console.log(`\n${danger}${bold}Please note:${reset}`);
      confirmInfo.risks.forEach(risk => console.log(`  ${danger}•${reset} ${risk}`));
    }
    const answer = (await this.ask(`\n${warning}Apply ${profile?.name}? [y/N]: ${reset}`)).toLowerCase();
    return answer === 'y' || answer === 'yes';
  }

  async applyProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) return;

    const confirmed = await this.confirmProfileApply(profileKey);
    if (!confirmed) {
      console.log(`\n${this.theme.dim}Profile application cancelled.${this.theme.reset}`);
      await this.pause();
      return;
    }

    this.selectedProfile = profileKey;
    console.log(`\n${this.theme.primary}Applying ${profile.name}...${this.theme.reset}`);
    console.log(`${this.theme.dim}${profile.description}${this.theme.reset}`);

    const result = await systemController.applyProfile(profile);
    this.reportResult(result, `${profile.name} applied successfully`);

    await this.loadData();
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
    const prefix = '   Processes: ';
    let line = `   ${dim}Processes:${reset} `;
    let col = prefix.length + 1; // terminal columns are 1-indexed
    const targets = [];

    PROCESS_VIEWS.forEach(view => {
      const text = ` ${view.label} `;
      const active = view.id === this.processView;
      line += active
        ? `${ctx.accent}${ctx.text.header}[${text}]${reset} `
        : `${dim}[${text}]${reset} `;

      const width = text.length + 2; // the two brackets
      targets.push({
        row,
        colStart: col,
        colEnd: col + width - 1,
        action: { type: 'processView', id: view.id }
      });
      col += width + 1; // + the separating space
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
      const row = lines.length + 1;
      const { line, targets: hits } = this.processButtonRow(ctx, row);
      lines.push(line);
      targets.push(...hits);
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
    const fetchStats = async () => {
      if (!MONITOR_FIELD_IDS.some(id => this.monitorFields[id])) return;
      try {
        stats = await systemController.getExtendedStats();
      } catch (e) {
        // A failed sample should not tear the monitor down; keep the last one.
      }
    };

    await fetchStats();
    this.drawMonitorScreen(stats);

    let redrawTimer = null;
    const startTimer = () => {
      if (redrawTimer) clearInterval(redrawTimer);
      redrawTimer = null;
      if (!this.monitorAutoRedraw) return;
      redrawTimer = setInterval(async () => {
        await fetchStats();
        this.drawMonitorScreen(stats);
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
    readline.emitKeypressEvents(process.stdin);
    enableMouse();

    let keepRunning = true;

    const applyFieldToggle = async (id) => {
      this.monitorFields[id] = !this.monitorFields[id];
      await fetchStats();
      await this.saveConfig();
    };

    // Mouse clicks arrive on the raw stream; Node's keypress parser has no idea
    // what they are, so they are read here and filtered out of onKeypress below.
    const onData = async (chunk) => {
      if (!keepRunning) return;
      const actions = parseClicks(chunk)
        .map(click => hitTest(this.clickTargets, click))
        .filter(Boolean);
      if (actions.length === 0) return;

      let changed = false;
      for (const action of actions) {
        if (action.type === 'processView' && action.id !== this.processView) {
          this.processView = action.id;
          changed = true;
        }
      }
      if (!changed) return;
      await this.saveConfig();
      this.drawMonitorScreen(stats);
    };

    const onKeypress = async (str, key) => {
      if (!keepRunning) return;
      if (key && isMouseSequence(key.sequence)) return;

      const name = key?.name;
      if (str === 'q' || name === 'escape' || (key?.ctrl && name === 'c')) {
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
        // Only Sidebar and Focus show one panel at a time, so only they have a
        // selection for these keys to move.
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
        // Shift steps backwards, so a style you overshot is one keypress away
        // rather than fourteen.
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
      }

      this.drawMonitorScreen(stats);
    };

    process.stdin.on('keypress', onKeypress);
    process.stdin.on('data', onData);

    while (keepRunning) {
      await this.delay(60);
    }

    // Mouse tracking is a mode the terminal stays in, so it has to be turned off
    // on the way out or the user's shell fills with escape sequences.
    if (redrawTimer) clearInterval(redrawTimer);
    disableMouse();
    process.stdin.removeListener('keypress', onKeypress);
    process.stdin.removeListener('data', onData);
    process.stdin.setRawMode(wasRaw);
    if (wasPaused) process.stdin.pause();

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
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

      const topProcesses = [...this.processes].sort((a, b) => b.cpu - a.cpu).slice(0, 10);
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
    const result = await systemController.applyProfile({
      services: [...this.customServices],
      processes: [...this.customProcesses],
      settings: {}
    });

    this.selectedProfile = 'custom';
    this.reportResult(result, 'Custom configuration applied');
    await this.loadData();
    await this.pause();
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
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
  console.error('Fatal error:', err);
  process.exit(1);
});
