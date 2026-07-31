// TUI screen mixin: systemmonitor
import {
  MONITOR_FIELDS, MONITOR_LAYOUTS, SINGLE_PANEL_LAYOUTS
} from '../../shared/monitor-config.js';
import { getStyle, isAccentOverridden } from '../../shared/monitor-styles.js';
import { PROCESS_VIEWS } from '../../shared/process-views.js';
import { createRenderContext, plainWidth } from '../monitor-render.js';
import { BAR_WIDTH } from '../tui-constants.js';
import { clipboardPayload } from '../../shared/ui/clipboard.js';
import { runSystemMonitorSession } from './systemmonitor-session.js';

export const showSystemMonitorMixin = {
  async showSystemMonitor() {
    await runSystemMonitorSession(this);
  },

  // A monitor snapshot as plain text — the shape someone actually wants to paste
  // into a bug report or forum thread.
  monitorClipboardText(stats: { cpu?: { model?: string } } | null) {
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
  monitorContext(width: number) {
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
  legendLines(ctx: { accent: string; text: { header: string } }, vertical: boolean) {
    const { dim, reset, success } = this.theme;
    const state = (id: string) => (this.monitorFields[id] ? `${success}ON ${reset}` : `${dim}OFF${reset}`);

    if (vertical) {
      return [
        `${ctx.accent}${ctx.text.header}FIELDS${reset}`,
        ...MONITOR_FIELDS.map(field =>
          `${dim}[${field.key}]${reset} ${field.short.padEnd(6)} ${state(field.id)}`
        )
      ];
    }

    const lines: string[] = [];
    for (let i = 0; i < MONITOR_FIELDS.length; i += 3) {
      lines.push(
        MONITOR_FIELDS.slice(i, i + 3)
          .map(field => `${dim}[${field.key}]${reset} ${field.label.padEnd(14)} ${state(field.id)}`)
          .join('  ')
      );
    }
    return lines;
  },
  processButtonRow(ctx: { accent: string; text: { header: string } }, row: number) {
    const { dim, reset } = this.theme;
    let line = `   ${dim}Processes:${reset} `;
    const targets: Array<{ row: number; colStart: number; colEnd: number; action: { type: string; id: string } }> = [];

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
  monitorChrome(ctx: { accent: string; text: { header: string } }) {
    const { dim, reset, success } = this.theme;
    const style = getStyle(this.monitorStyleId);
    const layout = MONITOR_LAYOUTS.find(entry => entry.id === this.monitorLayout);
    const onOff = (value: boolean) => (value ? `${success}ON${reset}` : `${dim}off${reset}`);
    const rule = `   ${dim}${'─'.repeat(72)}${reset}`;

    const lines = [...this.headerLines()];
    const targets: Array<{ row: number; colStart: number; colEnd: number; action: { type: string; id: string } }> = [];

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
      const { line, targets: hits } = this.processButtonRow(ctx, lines.length + 1);
      lines.push(line);
      const processRow = lines.length;
      hits.forEach(target => targets.push({ ...target, row: processRow }));
    }

    lines.push(rule);
    return { lines, targets };
  }
};
