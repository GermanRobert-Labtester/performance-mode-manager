// TUI color themes — palettes mirror the GUI themes in gui-themes.css.
//
// Colors are stored as hex and converted to ANSI at render time. Terminals that
// advertise truecolor get exact 24-bit output; everything else is downsampled to
// the 256-color cube so the themes stay legible over SSH and in basic consoles.

// Text attributes. These are not colors, so they survive even on a no-color
// terminal — which is exactly why the monitor's styles lean on them for the
// visual variance colors alone can't provide.
export const RESET = '\x1b[0m';
export const BOLD = '\x1b[1m';
export const DIM = '\x1b[2m';
export const ITALIC = '\x1b[3m';
export const UNDERLINE = '\x1b[4m';

// Text styling utilities
const STYLE_HEADER = BOLD;
const STYLE_SUBTLE = DIM;
const STYLE_WARNING = BOLD + '\x1b[33m'; // Bold yellow
const STYLE_SUCCESS = BOLD + '\x1b[32m'; // Bold green
const STYLE_INFO = BOLD + '\x1b[36m'; // Bold cyan

export type ColorMode = 'truecolor' | 'ansi256' | 'none';

// Terminals lie about color support in different ways, so check the two signals
// that are actually reliable and let NO_COLOR / FORCE_COLOR override both.
function forceColorMode(force: string | undefined): ColorMode | null {
  if (force === '0') return 'none';
  if (force === '3') return 'truecolor';
  return null;
}

function envColorMode(env: Record<string, string | undefined>): ColorMode | null {
  if (env.COLORTERM === 'truecolor' || env.COLORTERM === '24bit') return 'truecolor';
  if (/-256(color)?$/i.test(env.TERM ?? '')) return 'ansi256';
  if (env.TERM === 'dumb') return 'none';
  return null;
}

export function detectColorSupport(
  env: Record<string, string | undefined> = process.env,
  stream: { isTTY?: boolean } = process.stdout,
): ColorMode {
  if (env.NO_COLOR !== undefined) return 'none';
  const forced = forceColorMode(env.FORCE_COLOR);
  if (forced) return forced;
  if (!stream.isTTY && env.FORCE_COLOR === undefined) return 'none';
  return envColorMode(env) ?? 'ansi256';
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

// Map an 8-bit channel onto the 6 levels of the xterm color cube.
function channelToCubeIndex(value: number): number {
  if (value < 48) return 0;
  if (value < 115) return 1;
  return Math.min(5, Math.round((value - 35) / 40));
}

function rgbToAnsi256(r: number, g: number, b: number): number {
  // Near-grays land in the dedicated 24-step grayscale ramp, which is much
  // finer than anything the 6x6x6 cube can express.
  if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return 232 + Math.round(((r - 8) / 247) * 23);
  }
  return 16 + 36 * channelToCubeIndex(r) + 6 * channelToCubeIndex(g) + channelToCubeIndex(b);
}

export function hexToAnsi(hex: string, mode: ColorMode): string {
  if (mode === 'none') return '';
  const { r, g, b } = hexToRgb(hex);
  if (mode === 'truecolor') return `\x1b[38;2;${r};${g};${b}m`;
  return `\x1b[38;5;${rgbToAnsi256(r, g, b)}m`;
}

/** Source palette: hex colours plus grouping metadata, as written by hand
 * here and by users in their theme files. */
export interface ThemePalette {
  readonly name: string;
  readonly dark: boolean;
  readonly noColor?: boolean;
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly success: string;
  readonly warning: string;
  readonly error: string;
  readonly info: string;
  readonly text: string;
  readonly muted: string;
}

/** A palette resolved for one colour mode: semantic keys hold escape
 * sequences, plus the attribute codes and the raw primary hex. */
export interface TuiTheme {
  key: string;
  name: string;
  dark: boolean;
  mode: ColorMode;
  primary: string;
  secondary: string;
  accent: string;
  success: string;
  warning: string;
  error: string;
  info: string;
  text: string;
  muted: string;
  primaryHex: string;
  danger: string;
  reset: string;
  bold: string;
  dim: string;
}

// Palette definitions. `dark` marks whether the theme expects a dark terminal
// background — used to pick sensible defaults and to group them in the picker.
const PALETTES: Readonly<Record<string, ThemePalette>> = {
  dark: {
    name: 'Dark', dark: true,
    primary: '#3b82f6', secondary: '#64748b', accent: '#f59e0b',
    success: '#22c55e', warning: '#eab308', error: '#ef4444', info: '#06b6d4',
    // muted targets ≥4.5:1 against a black terminal background (WCAG AA).
    text: '#e2e8f0', muted: '#94a3b8'
  },
  light: {
    name: 'Light', dark: false,
    primary: '#2563eb', secondary: '#475569', accent: '#d97706',
    success: '#16a34a', warning: '#ca8a04', error: '#dc2626', info: '#0891b2',
    text: '#1e293b', muted: '#475569'
  },
  neon: {
    name: 'Neon', dark: true,
    primary: '#ff00ff', secondary: '#7b2fbe', accent: '#ffe600',
    success: '#00ffa3', warning: '#ffe600', error: '#ff2d55', info: '#00e5ff',
    text: '#f0f0ff', muted: '#a899c4'
  },
  nord: {
    name: 'Nord', dark: true,
    primary: '#88c0d0', secondary: '#4c566a', accent: '#d08770',
    success: '#a3be8c', warning: '#ebcb8b', error: '#bf616a', info: '#81a1c1',
    text: '#eceff4', muted: '#7b88a1'
  },
  dracula: {
    name: 'Dracula', dark: true,
    primary: '#bd93f9', secondary: '#6272a4', accent: '#ffb86c',
    success: '#50fa7b', warning: '#f1fa8c', error: '#ff5555', info: '#8be9fd',
    text: '#f8f8f2', muted: '#7d8fbf'
  },
  solarized: {
    name: 'Solarized', dark: true,
    primary: '#268bd2', secondary: '#586e75', accent: '#cb4b16',
    success: '#859900', warning: '#b58900', error: '#dc322f', info: '#2aa198',
    text: '#93a1a1', muted: '#839496'
  },
  cyberpunk: {
    name: 'Cyberpunk', dark: true,
    primary: '#00f0ff', secondary: '#6b21a8', accent: '#fcee0a',
    success: '#00ff9f', warning: '#fcee0a', error: '#ff003c', info: '#00f0ff',
    text: '#e0f7ff', muted: '#a07cc9'
  },
  'tokyo-night': {
    name: 'Tokyo Night', dark: true,
    primary: '#7aa2f7', secondary: '#565f89', accent: '#ff9e64',
    success: '#9ece6a', warning: '#e0af68', error: '#f7768e', info: '#7dcfff',
    text: '#c0caf5', muted: '#7a83b0'
  },
  gruvbox: {
    name: 'Gruvbox', dark: true,
    primary: '#83a598', secondary: '#665c54', accent: '#fe8019',
    success: '#b8bb26', warning: '#fabd2f', error: '#fb4934', info: '#8ec07c',
    text: '#ebdbb2', muted: '#a89984'
  },
  catppuccin: {
    name: 'Catppuccin', dark: true,
    primary: '#cba6f7', secondary: '#585b70', accent: '#fab387',
    success: '#a6e3a1', warning: '#f9e2af', error: '#f38ba8', info: '#89dceb',
    text: '#cdd6f4', muted: '#8a8fa8'
  },
  monokai: {
    name: 'Monokai', dark: true,
    primary: '#66d9ef', secondary: '#75715e', accent: '#fd971f',
    success: '#a6e22e', warning: '#e6db74', error: '#f92672', info: '#66d9ef',
    text: '#f8f8f2', muted: '#95917a'
  },
  'one-dark': {
    name: 'One Dark', dark: true,
    primary: '#61afef', secondary: '#5c6370', accent: '#d19a66',
    success: '#98c379', warning: '#e5c07b', error: '#e06c75', info: '#56b6c2',
    text: '#abb2bf', muted: '#848b98'
  },
  'rose-pine': {
    name: 'Rosé Pine', dark: true,
    primary: '#c4a7e7', secondary: '#6e6a86', accent: '#ebbcba',
    success: '#9ccfd8', warning: '#f6c177', error: '#eb6f92', info: '#31748f',
    text: '#e0def4', muted: '#908ca8'
  },
  everforest: {
    name: 'Everforest', dark: true,
    primary: '#a7c080', secondary: '#5c6a72', accent: '#e69875',
    success: '#a7c080', warning: '#dbbc7f', error: '#e67e80', info: '#7fbbb3',
    text: '#d3c6aa', muted: '#9da9a0'
  },
  'ayu-mirage': {
    name: 'Ayu Mirage', dark: true,
    primary: '#73d0ff', secondary: '#5c6773', accent: '#ffcc66',
    success: '#bae67e', warning: '#ffcc66', error: '#f28779', info: '#95e6cb',
    text: '#cbccc6', muted: '#848d99'
  },
  paper: {
    name: 'Paper', dark: false,
    primary: '#1e6fd9', secondary: '#57606a', accent: '#bc4c00',
    success: '#1a7f37', warning: '#9a6700', error: '#cf222e', info: '#0969da',
    text: '#24292f', muted: '#57606a'
  },
  synthwave: {
    name: 'Synthwave', dark: true,
    primary: '#ff7edb', secondary: '#495495', accent: '#03edf9',
    success: '#72f1b8', warning: '#fede5d', error: '#fe4450', info: '#03edf9',
    text: '#f4eeff', muted: '#b893ce'
  },
  kanagawa: {
    name: 'Kanagawa', dark: true,
    primary: '#7e9cd8', secondary: '#54546d', accent: '#ffa066',
    success: '#98bb6c', warning: '#e6c384', error: '#e46876', info: '#7fb4ca',
    text: '#dcd7ba', muted: '#949188'
  },
  oled: {
    name: 'OLED Black', dark: true,
    primary: '#3d9bff', secondary: '#8e8e93', accent: '#00d4aa',
    success: '#2ecc71', warning: '#f1c40f', error: '#ff453a', info: '#64d2ff',
    text: '#f2f2f7', muted: '#98989d'
  },
  'solarized-light': {
    name: 'Solarized Light', dark: false,
    primary: '#268bd2', secondary: '#93a1a1', accent: '#cb4b16',
    success: '#859900', warning: '#b58900', error: '#dc322f', info: '#2aa198',
    // muted is base01: base00 (#657b83) is 4.45:1 on white, just under AA.
    text: '#073642', muted: '#586e75'
  },
  'night-owl': {
    name: 'Night Owl', dark: true,
    primary: '#82aaff', secondary: '#5f7e97', accent: '#c792ea',
    success: '#addb67', warning: '#ffcb8b', error: '#ef5350', info: '#7fdbca',
    text: '#d6deeb', muted: '#8ba7c7'
  },
  sepia: {
    name: 'Sepia', dark: false,
    primary: '#8c5a2b', secondary: '#6b573d', accent: '#b04a3a',
    success: '#5c7a3a', warning: '#a67c00', error: '#b04a3a', info: '#4a708b',
    text: '#433422', muted: '#6b573d'
  },
  fedora: {
    name: 'Fedora', dark: true,
    primary: '#51a2da', secondary: '#3c6eb4', accent: '#74c0e3',
    success: '#7cc86b', warning: '#e5a832', error: '#e05555', info: '#7ab8e3',
    text: '#e8eef5', muted: '#9db4cc'
  },
  plasma: {
    name: 'Plasma', dark: true,
    primary: '#9b7fe8', secondary: '#7a5fd0', accent: '#3daee9',
    success: '#6ccf7f', warning: '#e8c15a', error: '#ed6a5e', info: '#3daee9',
    text: '#eae4f7', muted: '#a99cc7'
  },
  thermal: {
    name: 'Thermal', dark: true,
    primary: '#ff7a45', secondary: '#d95b2c', accent: '#ffd166',
    success: '#9acd68', warning: '#ffb347', error: '#ff4d4d', info: '#ff9a6b',
    text: '#f5e9e2', muted: '#c9a898'
  },
  porcelain: {
    name: 'Porcelain', dark: false,
    primary: '#1f6f6d', secondary: '#4b626e', accent: '#8a4f9e',
    success: '#2e7d32', warning: '#9a6700', error: '#c0392b', info: '#15514f',
    text: '#1c2b33', muted: '#4b626e'
  },
  'high-contrast': {
    name: 'High Contrast', dark: true,
    primary: '#40b0ff', secondary: '#e0e0e0', accent: '#ffd700',
    success: '#00e000', warning: '#ffd700', error: '#ff4040', info: '#40b0ff',
    text: '#ffffff', muted: '#e0e0e0'
  },
  // Okabe–Ito inspired palette: distinct under protanopia/deuteranopia/tritanopia.
  'color-blind-safe': {
    name: 'Color Blind Safe', dark: true,
    primary: '#56b4e9', secondary: '#999999', accent: '#e69f00',
    success: '#009e73', warning: '#f0e442', error: '#d55e00', info: '#0072b2',
    text: '#f5f5f5', muted: '#b0b0b0'
  },
  // Terminal-only themes. These have no GUI counterpart — they exist because a
  // terminal can do things a browser window can't: inherit the user's own
  // palette, or drop color entirely for logs and screen readers.
  matrix: {
    name: 'Matrix', dark: true,
    primary: '#00ff41', secondary: '#008f11', accent: '#00ff41',
    success: '#00ff41', warning: '#9fef00', error: '#ff0000', info: '#00d936',
    text: '#00ff41', muted: '#33c94a'
  },
  amber: {
    name: 'Amber CRT', dark: true,
    primary: '#ffb000', secondary: '#a06800', accent: '#ffcc00',
    success: '#ffb000', warning: '#ffcc00', error: '#ff5f00', info: '#ffd700',
    text: '#ffb000', muted: '#c08000'
  },
  mono: {
    name: 'Monochrome', dark: true,
    primary: '#ffffff', secondary: '#808080', accent: '#d0d0d0',
    success: '#ffffff', warning: '#c0c0c0', error: '#ffffff', info: '#e0e0e0',
    text: '#ffffff', muted: '#a0a0a0'
  },
  'no-color': {
    name: 'No Color (accessible)', dark: true,
    noColor: true,
    primary: '#ffffff', secondary: '#ffffff', accent: '#ffffff',
    success: '#ffffff', warning: '#ffffff', error: '#ffffff', info: '#ffffff',
    text: '#ffffff', muted: '#ffffff'
  }
};

// Exported because user theme files are written against exactly this
// vocabulary; theme-loader.js validates against it and a test pins the two
// together so they cannot drift apart.
export const SEMANTIC_KEYS: readonly (keyof ThemePalette & keyof TuiTheme)[] = [
  'primary', 'secondary', 'accent', 'success',
  'warning', 'error', 'info', 'text', 'muted'
];

function buildTheme(key: string, palette: ThemePalette, mode: ColorMode): TuiTheme {
  // A no-color theme must stay readable, so it keeps bold/dim (which are
  // attributes, not colors) while emitting no color escapes at all.
  const effectiveMode: ColorMode = palette.noColor ? 'none' : mode;
  const convert = (hex: string): string => hexToAnsi(hex, effectiveMode);
  const error = convert(palette.error);
  return {
    key,
    name: palette.name,
    dark: palette.dark,
    mode: effectiveMode,
    primary: convert(palette.primary),
    secondary: convert(palette.secondary),
    accent: convert(palette.accent),
    success: convert(palette.success),
    warning: convert(palette.warning),
    error,
    info: convert(palette.info),
    text: convert(palette.text),
    muted: convert(palette.muted),
    // The semantic keys above are pre-converted to escape sequences, but the
    // monitor's styles need to blend a raw color with the palette, so keep the
    // source hex around for them.
    primaryHex: palette.primary,
    // Destructive-action highlight: alias of error so every palette gets one.
    danger: error,
    reset: RESET,
    bold: BOLD,
    dim: DIM,
  };
}

// Themes are rebuilt whenever color support changes so a single palette source
// can serve truecolor, 256-color, and no-color terminals alike.
export function buildThemes(mode: ColorMode = detectColorSupport()): Record<string, TuiTheme> {
  return Object.fromEntries(
    Object.entries(PALETTES).map(([key, palette]) => [key, buildTheme(key, palette, mode)])
  );
}

// The built-in roster. Deliberately does not grow when user themes are
// loaded: the theme gallery's coverage test pins this list, and a file in
// someone's config directory should not be able to change what "built-in"
// means. Use allThemeKeys() for the full picker roster.
export const THEME_KEYS = Object.keys(PALETTES);
export const THEMES = buildThemes();

const userThemeKeys: string[] = [];

/**
 * Merge validated user palettes (see shared/ui/theme-loader.js) into the
 * live roster. A built-in key is never shadowed — the loader rejects those
 * already, and this is the second lock on the same door.
 *
 * @param {Record<string, object>} palettes - key -> validated palette
 * @param {string} [mode] - colour support mode
 * @returns {string[]} the keys actually registered
 */
export function registerUserThemes(
  palettes: Readonly<Record<string, ThemePalette>> | null | undefined,
  mode: ColorMode = detectColorSupport(),
): string[] {
  const added: string[] = [];
  for (const [key, palette] of Object.entries(palettes ?? {})) {
    if (Object.hasOwn(PALETTES, key)) continue;
    THEMES[key] = buildTheme(key, palette, mode);
    if (!userThemeKeys.includes(key)) userThemeKeys.push(key);
    added.push(key);
  }
  return added;
}

/** Built-in themes plus any registered user themes, in picker order. */
export function allThemeKeys() {
  return [...THEME_KEYS, ...userThemeKeys];
}

/**
 * A theme repainted with a different `primary` — the distro accent.
 *
 * Only `primary` moves. An accent is a highlight colour, not a palette: a
 * distro's brand red has no opinion about what "success" or "muted" should
 * look like, and letting it near those would wreck contrast for a bit of
 * branding.
 *
 * @param {string} key
 * @param {string} accentHex - #rrggbb
 * @param {string} [mode]
 * @returns {object | null} null when the key or accent is unusable, so the
 *   caller keeps the unaccented theme rather than losing its palette.
 */
export function withAccent(
  key: string,
  accentHex: unknown,
  mode: ColorMode = detectColorSupport(),
): TuiTheme | null {
  if (typeof accentHex !== 'string' || !/^#[0-9a-f]{6}$/i.test(accentHex)) return null;
  const palette = PALETTES[key];
  if (!palette) return null;
  // no-color exists to emit no colour at all; an accent would defeat it.
  if (palette.noColor) return null;
  return buildTheme(key, { ...palette, primary: accentHex }, mode);
}

export class ProgressBar {
  width: number;
  theme: TuiTheme;

  constructor(width = 30, theme: TuiTheme = THEMES.dark) {
    this.width = width;
    this.theme = theme;
  }

  // The bar must re-read its theme when the user switches, otherwise it keeps
  // rendering the palette it was constructed with.
  setTheme(theme: TuiTheme): void {
    this.theme = theme;
  }

  render(value: number, max = 100, label = ''): string {
    const safeValue = Number.isFinite(value) ? value : 0;
    const percent = Math.min(100, Math.max(0, (safeValue / max) * 100));
    const filled = Math.round((percent / 100) * this.width);
    const empty = this.width - filled;

    const barColor = percent > 70 ? this.theme.error :
                     percent > 50 ? this.theme.warning :
                     percent > 25 ? this.theme.accent :
                     this.theme.success;

    const bar = '█'.repeat(filled) + '░'.repeat(empty);
    const percentStr = `${percent.toFixed(0)}%`.padStart(4, ' ');
    const { dim, reset } = this.theme;

    return `${label}${dim}[${reset}${barColor}${bar}${reset}${dim}]${reset} ${percentStr}`;
  }

}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = Number.isFinite(bytes) ? bytes : 0;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)}${units[unitIndex]}`;
}

export function formatTemp(celsius: number): string {
  if (!Number.isFinite(celsius) || celsius <= 0) return '⚪';
  if (celsius > 80) return '🔴';
  if (celsius > 60) return '🟠';
  if (celsius > 40) return '🟡';
  return '🟢';
}

// Enhanced text formatting functions
export function formatHeader(text: string): string {
  return STYLE_HEADER + text + RESET;
}

export function formatSubtle(text: string): string {
  return STYLE_SUBTLE + text + RESET;
}

export function formatWarning(text: string): string {
  return STYLE_WARNING + text + RESET;
}

export function formatSuccess(text: string): string {
  return STYLE_SUCCESS + text + RESET;
}

export function formatInfo(text: string): string {
  return STYLE_INFO + text + RESET;
}

export function formatServiceName(name: string, theme: TuiTheme): string {
  return theme.primary + BOLD + name + RESET;
}

export function formatImpact(impact: string, theme: TuiTheme): string {
  const colors: Record<string, string> = {
    low: theme.success,
    medium: theme.warning,
    high: theme.error,
    unknown: theme.muted
  };
  const color = colors[impact.toLowerCase()] || theme.muted;
  return color + BOLD + impact + RESET;
}

export default {
  THEMES,
  THEME_KEYS,
  buildThemes,
  detectColorSupport,
  hexToAnsi,
  ProgressBar,
  formatBytes,
  formatTemp,
  formatHeader,
  formatSubtle,
  formatWarning,
  formatSuccess,
  formatInfo,
  formatServiceName,
  formatImpact
};
