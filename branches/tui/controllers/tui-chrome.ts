import { PROFILES } from '../../shared/tuning/core-profiles.js';
// BLOAT-01: TUI header/stats/menu chrome and feedback helpers.
import { padTo } from '../monitor-render.js';
import { renderHints } from '../command-palette.js';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isJsonObject, readJsonFileSync } from '../../shared/safe-json.js';
import { printStatsFor } from './tui-stats-display.js';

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

// Keep in sync with PROFILE_ORDER in tui-app.ts (menu display order).
const PROFILE_ORDER = [
  'balanced', 'power-saver', 'performance', 'extreme-power', 'extreme-performance'
] as const;

export const tuiChromeMixin = {
  clear() {
    if (this.screenReaderMode) {
      console.log('\n---');
      return;
    }
    console.clear();
  },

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
  },

  printHeader() {
    this.headerLines().forEach(line => console.log(line));
  },

  printStats() {
    printStatsFor(this);
  },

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
  },

  showLoading(message = 'Loading...') {
    if (this.screenReaderMode) {
      console.log(`${message}...`);
      return;
    }
    const { info, dim, reset } = this.theme;
    process.stdout.write(`${info}⏳ ${message}${dim}...${reset}`);
  },

  clearLoading() {
    // The loading message was written without a newline, so the cursor is
    // still on that line: return to column 0 and clear it in place.
    if (this.screenReaderMode) return;
    process.stdout.write('\r\x1b[2K');
  },

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  },

  showSuccess(message) {
    const { success, reset } = this.theme;
    console.log(`${success}✓ ${message}${reset}`);
  },

  showWarning(message) {
    const { warning, reset } = this.theme;
    console.log(`${warning}⚠ ${message}${reset}`);
  },

  showError(message) {
    const { error, reset } = this.theme;
    console.log(`${error}✗ ${message}${reset}`);
  }

};
