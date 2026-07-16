// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// Rendering primitives for the System Monitor: it resolves a style plus the
// active global theme into one context object, and every field and layout draws
// through that context rather than reaching for escape codes itself.

import { hexToAnsi, BOLD, DIM, ITALIC, UNDERLINE, RESET } from './themes.js';
import { resolveAccentHex } from '../shared/monitor-styles.js';
import { truncate as sharedTruncate, formatPercent } from '../shared/format.js';

const BORDERS = {
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  heavy:  { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
  dashed: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '╌', v: '╎' },
  ascii:  { tl: '+', tr: '+', bl: '+', br: '+', h: '=', v: '|' }
};

// Prefer double borders for visual consistency; layouts can still request
// style-specific borders via the style definition.
const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

// Every width calculation has to measure what the terminal will actually show,
// not the escape codes we asked it to show it with.
export function plainWidth(text) {
  return String(text ?? '').replace(ANSI_PATTERN, '').length;
}

export function padTo(text, width) {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
  const padding = Math.max(0, safeWidth - plainWidth(text));
  return String(text ?? '') + ' '.repeat(padding);
}

// Shared with the GUI so truncation never disagrees across front-ends.
export function truncate(text, max) {
  return sharedTruncate(text, max);
}

// Clips to a visible-column budget while keeping the escape codes intact. A
// naive slice would cut a color sequence in half and leak it across the rest of
// the screen, so the codes are copied through without counting toward the width.
export function clipAnsi(text, max) {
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

// Lays columns of already-rendered lines beside each other, padding short
// columns so a tall panel next to a short one doesn't drag the borders out of
// alignment.
export function joinHorizontal(columns, gap = 2) {
  const widths = columns.map(col => Math.max(0, ...col.map(plainWidth)));
  const height = Math.max(0, ...columns.map(col => col.length));
  const lines = [];
  for (let row = 0; row < height; row++) {
    const joined = columns
      .map((col, i) => padTo(col[row] ?? '', widths[i]))
      .join(' '.repeat(gap));
    // Padding past the final column is invisible but real: it pushes the line
    // over the terminal width and makes it wrap.
    lines.push(joined.trimEnd());
  }
  return lines;
}

// `width` is the budget a single content line has to work with, after borders,
// padding, and anything a layout has already reserved. Fields consult it to
// decide how much they can lay out side by side.
export function createRenderContext({
  theme, themeKey, style, bold, underline, precision, barWidth = 25, width = 76
}) {
  const accent = hexToAnsi(resolveAccentHex(style, themeKey, theme.primaryHex), theme.mode);

  // Bold is a master gate rather than a forcer: switching it off strips bold
  // from the whole monitor (some terminals render it as an illegible color
  // shift), while leaving it on lets each style decide via its own headerWeight.
  const boldOn = bold ? BOLD : '';
  const text = {
    header: (style.headerWeight === 'bold' ? boldOn : '') + (underline ? UNDERLINE : ''),
    label: style.labelStyle === 'italic' ? ITALIC : '',
    value: style.valueWeight === 'dim' ? DIM : ''
  };

  const { dim, reset } = theme;

  // The accent gives a style its identity, but a pegged CPU still has to shout:
  // above the warning bands the semantic colors win, so no style can dress up a
  // machine that is on fire as merely stylish.
  const barColor = percent =>
    percent > 70 ? theme.error :
    percent > 50 ? theme.warning :
    accent;

  const bar = (value, max = 100, label = '') => {
    const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
    const safe = Number.isFinite(value) ? value : 0;
    const percent = Math.min(100, Math.max(0, (safe / safeMax) * 100));
    const filled = Math.round((percent / 100) * barWidth);
    const empty = Math.max(0, barWidth - filled);
    const glyphs = style.tui ?? { filled: '#', empty: '-', gauge: 'ascii' };

    // On no-color / screen-reader friendly modes, skip decorative glyphs and
    // emit a plain percentage so assistive tools get unambiguous numbers.
    if (theme.mode === 'none' || theme.key === 'no-color') {
      const plain = formatPercent(percent, precision);
      return `${label}${label ? ' ' : ''}${plain}`;
    }

    const filledGlyph = String(glyphs.filled ?? '#').slice(0, 1);
    const emptyGlyph = String(glyphs.empty ?? '-').slice(0, 1);
    const drawn = filledGlyph.repeat(filled) + emptyGlyph.repeat(empty);
    const color = barColor(percent);
    const pct = formatPercent(percent, precision).padStart(precision > 0 ? 5 + precision : 4);
    const value_ = `${text.value}${pct}${reset}`;
    const styled = `${color}${drawn}${reset}`;

    switch (glyphs.gauge) {
      case 'dots':    return `${label} ${styled} (${value_})`;
      case 'bracket': return `${label} ${dim}◀${reset}${styled}${dim}▶${reset} [${value_}]`;
      case 'ascii':   return `${label} [${styled}] ${value_}`;
      case 'clean':   return `${label} ${styled}  ${value_}`;
      case 'block':
      default:        return `${label}${dim}[${reset}${styled}${dim}]${reset} ${value_}`;
    }
  };

  const header = label => `${accent}${text.header}${label}${reset}`;
  const label = text_ => `${text.label}${dim}${text_}${reset}`;
  const value = text_ => `${text.value}${text_}${reset}`;

  // maxWidth is the total width the finished box may occupy, borders included.
  // Without it a panel sizes itself to its content and happily runs off the
  // right edge of the terminal — which is what a 16-core CPU panel does when it
  // has a nav column beside it.
  const box = (title, lines, minWidth = 40, maxWidth = Infinity) => {
    const chars = BORDERS[style.tui.border] ?? BORDERS.single;
    const cap = Math.max(8, maxWidth - 4); // 2 border glyphs + 2 padding spaces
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
