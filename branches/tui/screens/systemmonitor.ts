// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: systemmonitor
import monitor from '../../shared/monitoring/monitor-service.js';
import { warn as logWarn } from '../../shared/log.js';
import {
  MONITOR_FIELDS, MONITOR_FIELD_IDS, MONITOR_LAYOUTS, MONITOR_LAYOUT_IDS, LEGEND_POSITIONS, SINGLE_PANEL_LAYOUTS, nextIn, prevIn
} from '../../shared/monitor-config.js';
import { STYLE_IDS, getStyle, isAccentOverridden } from '../../shared/monitor-styles.js';
import { PROCESS_VIEWS, nextProcessView } from '../../shared/process-views.js';
import { createRenderContext, plainWidth } from '../monitor-render.js';
import {
  enableMouse, disableMouse, createTerminalInput, hitTest
} from '../monitor-input.js';
import { BAR_WIDTH, REFRESH_RATES_MS, PRECISION_STEPS } from '../tui-constants.js';
import { clipboardPayload } from '../../shared/ui/clipboard.js';

export const showSystemMonitorMixin = {
  async showSystemMonitor() {
    this.onMonitorScreen = true;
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
    this.detachRlForRawSession();

    const wasRaw = process.stdin.isRaw;
    const wasPaused = process.stdin.isPaused();
    // Piped stdin has no setRawMode — degrade to line input instead of crashing.
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
      enableMouse();
    }
    process.stdin.resume();
    const terminalInput = createTerminalInput();

    let keepRunning = true;
    let paletteOnExit = false;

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

        // The palette is a global action, so it has to work here too. The monitor
        // owns the raw stream and cannot host a second raw session inside it, so
        // Ctrl+K closes the monitor and opens the palette on the way out — see
        // the paletteOnExit handling after the loop.
        if (name === 'ctrl-k') {
          paletteOnExit = true;
          keepRunning = false;
          return;
        }

        if (str === 'y') {
          this.yankToClipboard(this.monitorClipboardText(stats));
          this.drawMonitorScreen(stats);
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
      this.onMonitorScreen = false;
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

    this.attachRl();

    // Opened only after stdin is fully restored, so the palette's own key session
    // starts from a clean slate rather than nesting inside the monitor's.
    if (paletteOnExit && !this.hasShutDown) await this.openPalette();
  },

  // A monitor snapshot as plain text — the shape someone actually wants to paste
  // into a bug report or forum thread.
  monitorClipboardText(stats) {
    const { cpu, ram, gpu, power, temp } = this.stats;
    const fields = [
      { label: 'CPU', value: `${cpu}%` },
      { label: 'RAM', value: `${ram}%` },
      { label: 'GPU', value: `${gpu}%` },
      { label: 'Power', value: `${power}W` },
      { label: 'Temperature', value: `${temp}°C` },
      { label: 'Profile', value: this.selectedProfile }
    ];
    if (stats?.cpu?.model) fields.push({ label: 'CPU model', value: stats.cpu.model });
    return clipboardPayload({
      label: 'Performance Mode Manager snapshot',
      value: new Date().toISOString(),
      fields
    });
  },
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
  },
  showsProcessPanel() {
    return this.monitorFields.topProcesses || this.monitorLayout === 'split';
  },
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
  },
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
  },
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
    lines.push(`   ${dim}[y]${reset} Yank snapshot  ${dim}[Ctrl+K]${reset} Command palette`);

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
};
