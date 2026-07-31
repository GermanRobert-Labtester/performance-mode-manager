// Appearance manager: owns every visual preference (color theme, layout
// density, effect intensity, font scale, zoom) and persists them.
//
// Each preference maps to an attribute or variable the stylesheet reacts to:
//   theme    -> body[data-theme]     (color palette)
//   density  -> body[data-density]   (spacing/sizing tokens)
//   effects  -> body[data-effects]   (animations/shadows on or off)
//   font     -> --font-scale         (letter size, layout untouched)
//   zoom     -> webFrame zoom factor (everything scales, via preload)

import { LIGHT_THEMES } from '../shared/monitor-styles.js';
import {
  KDE_TOKEN_KEYS,
  asKdeTheme,
  asUserThemes,
  type KdeTheme,
  type UserTheme,
} from '../shared/ipc-validators/theme.js';
import { storageGet, storageSet } from './storage.js';
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';

interface ThemeMeta {
  key: string;
  label: string;
  group: 'dark' | 'light' | 'terminal';
}

interface AppearanceApi {
  getKdeTheme(): Promise<unknown>;
  onKdeThemeChanged?(callback: (theme: unknown) => void): (() => void) | undefined;
  getUserThemes?(): Promise<unknown>;
  setZoomFactor?(factor: number): void;
}

declare global {
  interface Window {
    api?: AppearanceApi;
  }
}

// Single source of truth for the theme roster. The picker cards, the key
// validation, and the tests all derive from this list — a theme that exists
// here must have a matching [data-theme="key"] block in gui-themes.css.
export const THEME_META: readonly Readonly<ThemeMeta>[] = Object.freeze([
  { key: 'dark', label: 'Dark', group: 'dark' },
  { key: 'neon', label: 'Neon', group: 'dark' },
  { key: 'nord', label: 'Nord', group: 'dark' },
  { key: 'dracula', label: 'Dracula', group: 'dark' },
  { key: 'solarized', label: 'Solarized', group: 'dark' },
  { key: 'cyberpunk', label: 'Cyberpunk', group: 'dark' },
  { key: 'tokyo-night', label: 'Tokyo Night', group: 'dark' },
  { key: 'gruvbox', label: 'Gruvbox', group: 'dark' },
  { key: 'catppuccin', label: 'Catppuccin', group: 'dark' },
  { key: 'monokai', label: 'Monokai', group: 'dark' },
  { key: 'one-dark', label: 'One Dark', group: 'dark' },
  { key: 'rose-pine', label: 'Rosé Pine', group: 'dark' },
  { key: 'everforest', label: 'Everforest', group: 'dark' },
  { key: 'ayu-mirage', label: 'Ayu Mirage', group: 'dark' },
  { key: 'synthwave', label: 'Synthwave', group: 'dark' },
  { key: 'kanagawa', label: 'Kanagawa', group: 'dark' },
  { key: 'oled', label: 'OLED Black', group: 'dark' },
  { key: 'night-owl', label: 'Night Owl', group: 'dark' },
  { key: 'fedora', label: 'Fedora', group: 'dark' },
  { key: 'plasma', label: 'Plasma', group: 'dark' },
  { key: 'thermal', label: 'Thermal', group: 'dark' },
  { key: 'light', label: 'Light', group: 'light' },
  { key: 'paper', label: 'Paper', group: 'light' },
  { key: 'solarized-light', label: 'Solarized Light', group: 'light' },
  { key: 'sepia', label: 'Sepia', group: 'light' },
  { key: 'porcelain', label: 'Porcelain', group: 'light' },
  { key: 'matrix', label: 'Matrix', group: 'terminal' },
  { key: 'amber-crt', label: 'Amber CRT', group: 'terminal' },
  { key: 'monochrome', label: 'Monochrome', group: 'terminal' },
  { key: 'high-contrast', label: 'High Contrast', group: 'terminal' },
  { key: 'color-blind-safe', label: 'Color Blind Safe', group: 'terminal' },
  { key: 'no-color', label: 'No Color', group: 'terminal' },
  // Grouped under 'dark' only because the picker needs a home for its card;
  // unlike every other entry, this one's actual lightness is not fixed. It
  // comes from the luminance of the user's KDE background at runtime — see
  // isLightTheme(). GUI-only: the TUI reads the terminal background instead.
  { key: 'kde-sync', label: 'KDE (follow system)', group: 'dark' }
]);

export const KDE_SYNC_THEME = 'kde-sync';

export const THEME_KEYS = THEME_META.map(meta => meta.key);

export const THEME_GROUPS = [
  { id: 'dark', labelKey: 'themeGroupDark' },
  { id: 'light', labelKey: 'themeGroupLight' },
  { id: 'terminal', labelKey: 'themeGroupTerminal' }
] as const;

export const DENSITIES = ['compact', 'cozy', 'spacious'] as const;
export type Density = (typeof DENSITIES)[number];
// 'auto' follows the OS prefers-reduced-motion setting; the explicit choices override it.
export const EFFECTS = ['auto', 'full', 'reduced'] as const;
export type Effects = (typeof EFFECTS)[number];

export const FONT_SCALE = { min: 0.8, max: 1.4, step: 0.1, initial: 1 };
export const ZOOM = { min: 0.6, max: 2.0, step: 0.1, initial: 1 };

interface NumberRange {
  min: number;
  max: number;
  step: number;
  initial: number;
}

export function loadNumber(key: string, { min, max, initial }: NumberRange): number {
  const value = parseFloat(storageGet(key, ''));
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : initial;
}

export function loadChoice<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  const value = storageGet(key, null);
  if (typeof value === 'string') {
    for (const candidate of valid) {
      if (candidate === value) return candidate;
    }
  }
  return fallback;
}

export function syncPressed(
  buttons: Iterable<HTMLElement>,
  isActive: (button: HTMLElement) => boolean,
): void {
  for (const btn of buttons) {
    const active = isActive(btn);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

// kde-colors.js emits tokens in the TUI's semantic vocabulary, where the
// foreground is "text". The stylesheet's matching custom property is
// --text-primary, so the two names have to be bridged explicitly here: a
// blind --${token} would quietly set a --text property that nothing reads,
// and the KDE foreground colour would just never appear.
export const KDE_TOKEN_TO_CSS_VAR = Object.freeze({
  'bg-primary': '--bg-primary',
  'bg-secondary': '--bg-secondary',
  'primary': '--primary',
  'text': '--text-primary'
});

// User theme files are written in the TUI's palette vocabulary (see
// shared/ui/theme-loader.js), which this bridges to the stylesheet's names.
// Two of them are not one-to-one and are the reason this table exists rather
// than a naming convention: "error" is the TUI's name for what the
// stylesheet calls --danger, and "muted" is --text-secondary.
//
// `secondary` and `info` have no GUI equivalent and are deliberately absent:
// a user theme paints over a built-in base theme, so anything unmapped keeps
// the base theme's value instead of going undefined.
export const USER_TOKEN_TO_CSS_VAR = Object.freeze({
  'primary': '--primary',
  'accent': '--accent',
  'success': '--success',
  'warning': '--warning',
  'error': '--danger',
  'text': '--text-primary',
  'muted': '--text-secondary',
  'bg-primary': '--bg-primary',
  'bg-secondary': '--bg-secondary'
});

// Every theme but kde-sync has its lightness baked into its palette, so a
// static set answers for them. kde-sync is whatever the user's KDE
// background happens to be right now, so it has to be asked at apply time —
// otherwise a Breeze Light desktop gets the dark-background contrast rules
// painted onto white.
export function isLightTheme(
  theme: string,
  kdeTheme: KdeTheme | null,
  userThemes: Readonly<Record<string, UserTheme>> = {},
): boolean {
  if (theme === KDE_SYNC_THEME) return kdeTheme ? !kdeTheme.dark : false;
  // A user theme carries its own dark flag; it is not in LIGHT_THEMES and
  // never can be, since that set is fixed at build time.
  if (userThemes[theme]) return !userThemes[theme].dark;
  return LIGHT_THEMES.has(theme);
}

