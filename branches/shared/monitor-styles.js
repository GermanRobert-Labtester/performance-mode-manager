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

// Styles carry render hints for both front-ends. `tui` describes glyphs and box
// drawing; `gui` names the CSS treatment. Neither app reads the other's hints.
export const MONITOR_STYLES = [
  {
    id: 'solid-blocks',
    name: 'Solid Blocks',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 1,
    tui: { filled: '█', empty: '░', gauge: 'block', border: 'double' },
    gui: { bar: 'solid', border: 'double', radius: 'md' }
  },
  {
    id: 'slim-lines',
    name: 'Slim Lines',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'normal', labelStyle: 'normal', valueWeight: 'dim',
    precision: 0,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'sm' }
  },
  {
    id: 'minimalist-dots',
    name: 'Minimalist Dots',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'normal', labelStyle: 'italic', valueWeight: 'dim',
    precision: 0,
    tui: { filled: '●', empty: '○', gauge: 'dots', border: 'dashed' },
    gui: { bar: 'dotted', border: 'dashed', radius: 'lg' }
  },
  {
    id: 'retro-ascii',
    name: 'Retro ASCII',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 1,
    tui: { filled: '#', empty: '-', gauge: 'ascii', border: 'ascii' },
    gui: { bar: 'ascii', border: 'ascii', radius: 'none' }
  },
  {
    id: 'braille-micro',
    name: 'Braille Micro',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'normal', labelStyle: 'normal', valueWeight: 'dim',
    precision: 0,
    tui: { filled: '⣿', empty: '⠂', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'none' }
  },
  {
    id: 'heavy-impact',
    name: 'Heavy Impact',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 0,
    tui: { filled: '■', empty: '□', gauge: 'block', border: 'heavy' },
    gui: { bar: 'solid', border: 'heavy', radius: 'none' }
  },
  {
    // Built for the light global themes: hairline rules, no bold, no fill weight.
    id: 'paper-trail',
    name: 'Paper Trail',
    accentMode: 'theme', accentColor: null,
    headerWeight: 'normal', labelStyle: 'italic', valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▬', empty: '·', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'sm' }
  },
  {
    id: 'cyberpunk-gauges',
    name: 'Cyberpunk Gauges',
    accentMode: 'fixed', accentColor: '#00f0ff',
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 2,
    tui: { filled: '▶', empty: '▷', gauge: 'bracket', border: 'heavy' },
    gui: { bar: 'segmented', border: 'heavy', radius: 'none' }
  },
  {
    id: 'matrix-rain',
    name: 'Matrix Rain',
    accentMode: 'fixed', accentColor: '#00ff41',
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 0,
    tui: { filled: '█', empty: '░', gauge: 'block', border: 'double' },
    gui: { bar: 'solid', border: 'double', radius: 'none' }
  },
  {
    id: 'synthwave-sunset',
    name: 'Synthwave Sunset',
    accentMode: 'fixed', accentColor: '#ff7edb',
    headerWeight: 'bold', labelStyle: 'italic', valueWeight: 'normal',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'bracket', border: 'double' },
    gui: { bar: 'gradient', border: 'double', radius: 'lg' }
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    accentMode: 'fixed', accentColor: '#88c0d0',
    headerWeight: 'normal', labelStyle: 'italic', valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'slim', border: 'single', radius: 'md' }
  },
  {
    id: 'dracula-nightshade',
    name: 'Dracula Nightshade',
    accentMode: 'fixed', accentColor: '#bd93f9',
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'dim',
    precision: 1,
    tui: { filled: '█', empty: '░', gauge: 'clean', border: 'single' },
    gui: { bar: 'gradient', border: 'single', radius: 'md' }
  },
  {
    id: 'gruvbox-retro',
    name: 'Gruvbox Retro',
    accentMode: 'fixed', accentColor: '#fe8019',
    headerWeight: 'bold', labelStyle: 'normal', valueWeight: 'normal',
    precision: 1,
    tui: { filled: '▓', empty: '░', gauge: 'block', border: 'heavy' },
    gui: { bar: 'solid', border: 'heavy', radius: 'sm' }
  },
  {
    id: 'tokyo-nights',
    name: 'Tokyo Nights',
    accentMode: 'fixed', accentColor: '#7aa2f7',
    headerWeight: 'bold', labelStyle: 'italic', valueWeight: 'dim',
    precision: 1,
    tui: { filled: '▰', empty: '▱', gauge: 'clean', border: 'single' },
    gui: { bar: 'gradient', border: 'single', radius: 'lg' }
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    accentMode: 'fixed', accentColor: '#cba6f7',
    headerWeight: 'normal', labelStyle: 'italic', valueWeight: 'dim',
    precision: 1,
    tui: { filled: '●', empty: '○', gauge: 'dots', border: 'dashed' },
    gui: { bar: 'dotted', border: 'dashed', radius: 'lg' }
  }
];

const VALID_HEADER = new Set(['bold', 'normal']);
const VALID_LABEL = new Set(['normal', 'italic']);
const VALID_VALUE = new Set(['normal', 'dim']);
const VALID_ACCENT = new Set(['theme', 'fixed']);

export function validateStyle(style) {
  if (!style || typeof style !== 'object') return false;
  if (typeof style.id !== 'string' || !style.id) return false;
  if (!VALID_ACCENT.has(style.accentMode)) return false;
  if (style.accentMode === 'fixed' && typeof style.accentColor !== 'string') return false;
  if (!VALID_HEADER.has(style.headerWeight)) return false;
  if (!VALID_LABEL.has(style.labelStyle)) return false;
  if (!VALID_VALUE.has(style.valueWeight)) return false;
  if (!Number.isInteger(style.precision) || style.precision < 0 || style.precision > 3) return false;
  if (!style.tui || typeof style.tui.filled !== 'string' || typeof style.tui.empty !== 'string') return false;
  if (!style.gui || typeof style.gui.bar !== 'string') return false;
  return true;
}

// Drop invalid style definitions at module load so a bad entry cannot crash
// either front-end at render time.
const _invalid = MONITOR_STYLES.filter(style => !validateStyle(style));
if (_invalid.length) {
  logWarn('Some monitor styles failed validation and were ignored:', _invalid.map(s => s?.id));
  for (let i = MONITOR_STYLES.length - 1; i >= 0; i -= 1) {
    if (!validateStyle(MONITOR_STYLES[i])) MONITOR_STYLES.splice(i, 1);
  }
}

export const STYLE_IDS = MONITOR_STYLES.map(style => style.id);

export function getStyle(id) {
  return MONITOR_STYLES.find(style => style.id === id) ?? MONITOR_STYLES[0];
}

// A fixed accent is only honored on dark, color-capable global themes. On a
// light theme it would be illegible against the background, and on a colorless
// theme it would defeat the point of choosing one — in both cases the global
// theme's own primary takes over, so every style stays usable everywhere.
export function resolveAccentHex(style, themeKey, themePrimaryHex) {
  if (style.accentMode !== 'fixed') return themePrimaryHex;
  if (LIGHT_THEMES.has(themeKey) || COLORLESS_THEMES.has(themeKey)) return themePrimaryHex;
  return style.accentColor;
}

// True when the style's signature color is actually being shown, so the UI can
// tell the user why "Matrix Rain" looks theme-colored on Paper instead of green.
export function isAccentOverridden(style, themeKey) {
  return style.accentMode === 'fixed'
    && (LIGHT_THEMES.has(themeKey) || COLORLESS_THEMES.has(themeKey));
}

export default { MONITOR_STYLES, STYLE_IDS, getStyle, resolveAccentHex, isAccentOverridden };
