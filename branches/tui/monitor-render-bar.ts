// Bar / gauge helpers for System Monitor render context.
import { formatPercent } from '../shared/format.js';
import type { MonitorStyle } from '../shared/monitor-styles.js';
import type { TuiTheme } from './themes.js';
import { DIM, RESET } from './themes.js';

export function barColorFor(percent: number, theme: TuiTheme, accent: string): string {
  if (percent > 70) return theme.error;
  if (percent > 50) return theme.warning;
  return accent;
}

export type BarArgs = {
  value: number;
  max: number;
  label: string;
  barWidth: number;
  style: MonitorStyle;
  theme: TuiTheme;
  accent: string;
  precision: number;
  textValue: string;
  dim: string;
  reset: string;
};

function plainBar(percent: number, precision: number, label: string): string {
  const plain = formatPercent(percent, precision);
  return `${label}${label ? ' ' : ''}${plain}`;
}

type GaugeLineOpts = {
  gauge: string | undefined;
  label: string;
  styled: string;
  value_: string;
  dim: string;
  reset: string;
};

function gaugeLine(opts: GaugeLineOpts): string {
  const { gauge, label, styled, value_, dim, reset } = opts;
  const formats: Record<string, string> = {
    dots: `${label} ${styled} (${value_})`,
    bracket: `${label} ${dim}◀${reset}${styled}${dim}▶${reset} [${value_}]`,
    ascii: `${label} [${styled}] ${value_}`,
    clean: `${label} ${styled}  ${value_}`,
    block: `${label}${dim}[${reset}${styled}${dim}]${reset} ${value_}`,
  };
  return formats[gauge ?? ''] ?? formats.block;
}

export function renderBar(args: BarArgs): string {
  const { value, max, label, barWidth, style, theme, accent, precision, textValue, dim, reset } = args;
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const safe = Number.isFinite(value) ? value : 0;
  const percent = Math.min(100, Math.max(0, (safe / safeMax) * 100));
  const filled = Math.round((percent / 100) * barWidth);
  const empty = Math.max(0, barWidth - filled);
  const glyphs = style.tui ?? { filled: '#', empty: '-', gauge: 'ascii' };

  // On no-color / screen-reader friendly modes, skip decorative glyphs.
  if (theme.mode === 'none' || theme.key === 'no-color') {
    return plainBar(percent, precision, label);
  }

  const filledGlyph = String(glyphs.filled ?? '#').slice(0, 1);
  const emptyGlyph = String(glyphs.empty ?? '-').slice(0, 1);
  const drawn = filledGlyph.repeat(filled) + emptyGlyph.repeat(empty);
  const color = barColorFor(percent, theme, accent);
  const pct = formatPercent(percent, precision).padStart(precision > 0 ? 5 + precision : 4);
  const value_ = `${textValue}${pct}${reset}`;
  const styled = `${color}${drawn}${reset}`;
  return gaugeLine({ gauge: glyphs.gauge, label, styled, value_, dim, reset });
}

export { DIM, RESET };
