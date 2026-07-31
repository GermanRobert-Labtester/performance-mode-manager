// Rendering primitives for the System Monitor: it resolves a style plus the
// active global theme into one context object, and every field and layout draws
// through that context rather than reaching for escape codes itself.

import { hexToAnsi, BOLD, DIM, ITALIC, UNDERLINE, RESET, type TuiTheme } from './themes.js';
import { resolveAccentHex, type MonitorStyle } from '../shared/monitor-styles.js';
import { truncate as sharedTruncate } from '../shared/format.js';
import { barColorFor, renderBar } from './monitor-render-bar.js';

// Re-exported for consumers that reached TuiTheme through this module before
// themes.ts became the canonical home of the type.
export type { TuiTheme };

export interface RenderContextOptions {
  theme: TuiTheme;
  themeKey: string;
  style: MonitorStyle;
  bold: boolean;
  underline: boolean;
  precision: number;
  barWidth?: number;
  width?: number;
}

interface BorderChars {
  tl: string;
  tr: string;
  bl: string;
  br: string;
  h: string;
  v: string;
}

const BORDERS: Record<string, BorderChars> = {
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  heavy:  { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
  dashed: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '╌', v: '╎' },
  ascii:  { tl: '+', tr: '+', bl: '+', br: '+', h: '=', v: '|' }
};

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

// Every width calculation has to measure what the terminal will actually show,
// not the escape codes we asked it to show it with.
export function plainWidth(text: unknown): number {
  return String(text ?? '').replace(ANSI_PATTERN, '').length;
}

export function padTo(text: unknown, width: number): string {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
  const padding = Math.max(0, safeWidth - plainWidth(text));
  return String(text ?? '') + ' '.repeat(padding);
}

// Shared with the GUI so truncation never disagrees across front-ends.
export function truncate(text: unknown, max?: number): string {
  return sharedTruncate(text, max);
}

// Clips to a visible-column budget while keeping the escape codes intact.
export function clipAnsi(text: string, max: number): string {
  if (plainWidth(text) <= max) return text;

  let out = '';
  let visible = 0;
  let i = 0;

  while (i < text.length && visible < max) {
    if (text[i] === '\x1b') {
      const escape = /^\x1b\[[0-9;]*m/.exec(text.slice(i));
      if (escape) {
        out += escape[0];
        i += escape[0].length;
        continue;
      }
    }
    out += text[i];
    visible++;
    i++;
  }
  return `${out}\x1b[0m`;
}

// Lays columns of already-rendered lines beside each other.
export function joinHorizontal(columns: readonly (readonly string[])[], gap = 2): string[] {
  const widths = columns.map(col => Math.max(0, ...col.map(plainWidth)));
  const height = Math.max(0, ...columns.map(col => col.length));
  const lines = [];
  for (let row = 0; row < height; row++) {
    const joined = columns
      .map((col, i) => padTo(col[row] ?? '', widths[i]))
      .join(' '.repeat(gap));
    lines.push(joined.trimEnd());
  }
  return lines;
}

function makeBox(
  style: MonitorStyle,
  accent: string,
  text: { header: string },
  reset: string,
) {
  return (title: string, lines: readonly string[], minWidth = 40, maxWidth = Infinity): string[] => {
    const chars = BORDERS[style.tui.border] ?? BORDERS.single;
    const cap = Math.max(8, maxWidth - 4);
    const clipped = lines.map(line => clipAnsi(line, cap));
    const shortTitle = truncate(title, cap - 6);

    const widest = Math.min(
      cap,
      Math.max(minWidth, ...clipped.map(plainWidth), plainWidth(shortTitle) + 6)
    );
    const inner = widest + 2;

    const titled = `${chars.tl}${chars.h.repeat(2)} ${text.header}${shortTitle}${RESET}${accent} `;
    const trailing = Math.max(0, inner - plainWidth(shortTitle) - 4);
    const top = `${accent}${titled}${chars.h.repeat(trailing)}${chars.tr}${reset}`;
    const bottom = `${accent}${chars.bl}${chars.h.repeat(inner)}${chars.br}${reset}`;

    const body = clipped.map(line =>
      `${accent}${chars.v}${reset} ${padTo(line, inner - 2)} ${accent}${chars.v}${reset}`
    );
    return [top, ...body, bottom];
  };
}

// `width` is the budget a single content line has to work with, after borders,
// padding, and anything a layout has already reserved.
export function createRenderContext({
  theme, themeKey, style, bold, underline, precision, barWidth = 25, width = 76
}: RenderContextOptions) {
  const accent = hexToAnsi(resolveAccentHex(style, themeKey, theme.primaryHex), theme.mode);

  // Bold is a master gate rather than a forcer.
  const boldOn = bold ? BOLD : '';
  const text = {
    header: (style.headerWeight === 'bold' ? boldOn : '') + (underline ? UNDERLINE : ''),
    label: style.labelStyle === 'italic' ? ITALIC : '',
    value: style.valueWeight === 'dim' ? DIM : ''
  };

  const { dim, reset } = theme;

  const barColor = (percent: number): string => barColorFor(percent, theme, accent);

  const bar = (value: number, max = 100, label = '') => renderBar({
    value, max, label, barWidth, style, theme, accent, precision,
    textValue: text.value, dim, reset,
  });

  const header = (label: string): string => `${accent}${text.header}${label}${reset}`;
  const label = (text_: string): string => `${text.label}${dim}${text_}${reset}`;
  const value = (text_: string): string => `${text.value}${text_}${reset}`;
  const box = makeBox(style, accent, text, reset);

  return {
    theme, themeKey, style, accent, text, precision, barWidth, width,
    dim, reset, bold: BOLD, italic: ITALIC, underline: UNDERLINE,
    warning: theme.warning,
    error: theme.error,
    success: theme.success,
    bar, box, header, label, value, barColor
  };
}

export default { createRenderContext, plainWidth, padTo, truncate };
