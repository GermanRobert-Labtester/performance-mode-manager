// The System Monitor's visual styles, shared by the TUI and the GUI so that a
// style called "Matrix Rain" means the same thing in both apps.
//
// A style deliberately does NOT own the app's colors outright:
//
//   accentMode: 'theme'  — follow whatever global theme is active. Always safe.
//   accentMode: 'fixed'  — carry a signature hue, but surrender it on global
//                          themes where it would clash (see resolveAccentHex).
//
import { warn as logWarn } from './log.js';

// That fallback is what lets these styles combine with all 23 global themes
// without a hand-maintained matrix of per-pair overrides: a neon green that
// looks superb on Nord is unreadable on Paper, so on Paper it simply isn't used.

// The only global themes with a light background. Both apps key their accent
// fallback off this list, which is why it lives here rather than in either
// app's own palette definitions.
export const LIGHT_THEMES = new Set(['light', 'paper', 'solarized-light', 'sepia', 'porcelain']);

// Global themes that must render without decorative color at all. The TUI's
// 'no-color' palette already forces its ANSI mode to 'none', but the GUI needs
// this list explicitly since CSS has no equivalent escape hatch.
export const COLORLESS_THEMES = new Set(['no-color']);

export type HeaderWeight = 'bold' | 'normal';
export type LabelStyle = 'normal' | 'italic';
export type ValueWeight = 'normal' | 'dim';

interface MonitorStyleBase {
  id: string;
  name: string;
  headerWeight: HeaderWeight;
  labelStyle: LabelStyle;
  valueWeight: ValueWeight;
  precision: number;
  tui: {
    filled: string;
    empty: string;
    gauge: string;
    border: string;
  };
  gui: {
    bar: string;
    border: string;
    radius: string;
  };
}

export type MonitorStyle = MonitorStyleBase &
  ({ accentMode: 'theme'; accentColor: null } | { accentMode: 'fixed'; accentColor: string });

// Styles carry render hints for both front-ends. `tui` describes glyphs and box
// drawing; `gui` names the CSS treatment. Neither app reads the other's hints.
export const MONITOR_STYLES: MonitorStyle[] = [
  {
    id: 'solid-blocks',
    name: 'Solid Blocks',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 1,
    tui: { filled: '█', empty: '░', gauge: 'block', border: 'double' },
    gui: { bar: 'solid', border: 'double', radius: 'md' },
  },
  {
    id: 'slim-lines',
    name: 'Slim Lines',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'normal',
    labelStyle: 'normal',
    valueWeight: 'dim',
    precision: 0,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'sm' },
  },
  {
    id: 'minimalist-dots',
    name: 'Minimalist Dots',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'normal',
    labelStyle: 'italic',
    valueWeight: 'dim',
    precision: 0,
    tui: { filled: '●', empty: '○', gauge: 'dots', border: 'dashed' },
    gui: { bar: 'dotted', border: 'dashed', radius: 'lg' },
  },
  {
    id: 'retro-ascii',
    name: 'Retro ASCII',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 1,
    tui: { filled: '#', empty: '-', gauge: 'ascii', border: 'ascii' },
    gui: { bar: 'ascii', border: 'ascii', radius: 'none' },
  },
  {
    id: 'braille-micro',
    name: 'Braille Micro',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'normal',
    labelStyle: 'normal',
    valueWeight: 'dim',
    precision: 0,
    tui: { filled: '⣿', empty: '⠂', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'none' },
  },
  {
    id: 'heavy-impact',
    name: 'Heavy Impact',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 0,
    tui: { filled: '■', empty: '□', gauge: 'block', border: 'heavy' },
    gui: { bar: 'solid', border: 'heavy', radius: 'none' },
  },
  {
    // Built for the light global themes: hairline rules, no bold, no fill weight.
    id: 'paper-trail',
    name: 'Paper Trail',
    accentMode: 'theme',
    accentColor: null,
    headerWeight: 'normal',
    labelStyle: 'italic',
    valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▬', empty: '·', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'sm' },
  },
  {
    id: 'cyberpunk-gauges',
    name: 'Cyberpunk Gauges',
    accentMode: 'fixed',
    accentColor: '#00f0ff',
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 2,
    tui: { filled: '▶', empty: '▷', gauge: 'bracket', border: 'heavy' },
    gui: { bar: 'segmented', border: 'heavy', radius: 'none' },
  },
  {
    id: 'matrix-rain',
    name: 'Matrix Rain',
    accentMode: 'fixed',
    accentColor: '#00ff41',
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 0,
    tui: { filled: '█', empty: '░', gauge: 'block', border: 'double' },
    gui: { bar: 'solid', border: 'double', radius: 'none' },
  },
  {
    id: 'synthwave-sunset',
    name: 'Synthwave Sunset',
    accentMode: 'fixed',
    accentColor: '#ff7edb',
    headerWeight: 'bold',
    labelStyle: 'italic',
    valueWeight: 'normal',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'bracket', border: 'double' },
    gui: { bar: 'gradient', border: 'double', radius: 'lg' },
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    accentMode: 'fixed',
    accentColor: '#88c0d0',
    headerWeight: 'normal',
    labelStyle: 'italic',
    valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'md' },
  },
  {
    id: 'dracula-nightshade',
    name: 'Dracula Nightshade',
    accentMode: 'fixed',
    accentColor: '#bd93f9',
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'dim',
    precision: 1,
    tui: { filled: '█', empty: '░', gauge: 'clean', border: 'single' },
    gui: { bar: 'gradient', border: 'single', radius: 'md' },
  },
  {
    id: 'gruvbox-retro',
    name: 'Gruvbox Retro',
    accentMode: 'fixed',
    accentColor: '#fe8019',
    headerWeight: 'bold',
    labelStyle: 'normal',
    valueWeight: 'normal',
    precision: 1,
    tui: { filled: '▓', empty: '░', gauge: 'block', border: 'heavy' },
    gui: { bar: 'solid', border: 'heavy', radius: 'sm' },
  },
  {
    id: 'tokyo-nights',
    name: 'Tokyo Nights',
    accentMode: 'fixed',
    accentColor: '#7aa2f7',
    headerWeight: 'bold',
    labelStyle: 'italic',
    valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'gradient', border: 'single', radius: 'lg' },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    accentMode: 'fixed',
    accentColor: '#cba6f7',
    headerWeight: 'normal',
    labelStyle: 'italic',
    valueWeight: 'dim',
    precision: 1,
    tui: { filled: '●', empty: '○', gauge: 'dots', border: 'dashed' },
    gui: { bar: 'dotted', border: 'dashed', radius: 'lg' },
  },
];

const VALID_HEADER = new Set(['bold', 'normal']);
const VALID_LABEL = new Set(['normal', 'italic']);
const VALID_VALUE = new Set(['normal', 'dim']);
const VALID_ACCENT = new Set(['theme', 'fixed']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasStringField(row: Record<string, unknown>, key: string): boolean {
  return typeof row[key] === 'string' && (row[key] as string).length > 0;
}

function validTui(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.filled === 'string' &&
    typeof value.empty === 'string' &&
    typeof value.gauge === 'string' &&
    typeof value.border === 'string'
  );
}

function validGui(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.bar === 'string' &&
    typeof value.border === 'string' &&
    typeof value.radius === 'string'
  );
}

function validPrecision(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 3
  );
}

function validAccent(style: Record<string, unknown>): boolean {
  if (typeof style.accentMode !== 'string' || !VALID_ACCENT.has(style.accentMode)) return false;
  if (style.accentMode !== 'fixed') return true;
  return typeof style.accentColor === 'string';
}

function validWeightField(value: unknown, allowed: ReadonlySet<string>): boolean {
  return typeof value === 'string' && allowed.has(value);
}

function validWeights(style: Record<string, unknown>): boolean {
  const headerOk = validWeightField(style.headerWeight, VALID_HEADER);
  const labelOk = validWeightField(style.labelStyle, VALID_LABEL);
  const valueOk = validWeightField(style.valueWeight, VALID_VALUE);
  return headerOk && labelOk && valueOk;
}

function validStyleFields(style: Record<string, unknown>): boolean {
  const accentOk = validAccent(style);
  const weightsOk = validWeights(style);
  const precisionOk = validPrecision(style.precision);
  const chromeOk = validTui(style.tui) && validGui(style.gui);
  return accentOk && weightsOk && precisionOk && chromeOk;
}

export function validateStyle(style: unknown): style is MonitorStyle {
  return isRecord(style) && hasStringField(style, 'id') && validStyleFields(style);
}

// The built-in registry is compiler-checked as MonitorStyle[]. Runtime validation
// remains exported for user/plugin-provided style data at the trust boundary.
if (MONITOR_STYLES.length === 0) logWarn('Monitor style registry is empty');

export const STYLE_IDS = MONITOR_STYLES.map((style) => style.id);

export function getStyle(id: unknown): MonitorStyle {
  const style = MONITOR_STYLES.find((candidate) => candidate.id === id) ?? MONITOR_STYLES[0];
  if (!style) throw new Error('Monitor style registry is empty');
  return style;
}

// A fixed accent is only honored on dark, color-capable global themes. On a
// light theme it would be illegible against the background, and on a colorless
// theme it would defeat the point of choosing one — in both cases the global
// theme's own primary takes over, so every style stays usable everywhere.
export function resolveAccentHex(
  style: MonitorStyle,
  themeKey: string,
  themePrimaryHex: string,
): string {
  if (style.accentMode !== 'fixed') return themePrimaryHex;
  if (LIGHT_THEMES.has(themeKey) || COLORLESS_THEMES.has(themeKey)) return themePrimaryHex;
  return style.accentColor;
}

// True when the style's signature color is actually being shown, so the UI can
// tell the user why "Matrix Rain" looks theme-colored on Paper instead of green.
export function isAccentOverridden(style: MonitorStyle, themeKey: string): boolean {
  return (
    style.accentMode === 'fixed' && (LIGHT_THEMES.has(themeKey) || COLORLESS_THEMES.has(themeKey))
  );
}

export default { MONITOR_STYLES, STYLE_IDS, getStyle, resolveAccentHex, isAccentOverridden };
