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
import { KDE_TOKEN_KEYS } from '../shared/ipc-validators/theme.js';
import { storageGet, storageSet } from './storage.js';
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';

// Single source of truth for the theme roster. The picker cards, the key
// validation, and the tests all derive from this list — a theme that exists
// here must have a matching [data-theme="key"] block in gui-themes.css.
export const THEME_META = Object.freeze([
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

const THEME_GROUPS = [
  { id: 'dark', labelKey: 'themeGroupDark' },
  { id: 'light', labelKey: 'themeGroupLight' },
  { id: 'terminal', labelKey: 'themeGroupTerminal' }
];

const DENSITIES = ['compact', 'cozy', 'spacious'];
// 'auto' follows the OS prefers-reduced-motion setting; the explicit choices override it.
const EFFECTS = ['auto', 'full', 'reduced'];

const FONT_SCALE = { min: 0.8, max: 1.4, step: 0.1, initial: 1 };
const ZOOM = { min: 0.6, max: 2.0, step: 0.1, initial: 1 };

function loadNumber(key, { min, max, initial }) {
  const value = parseFloat(storageGet(key, ''));
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : initial;
}

function loadChoice(key, valid, fallback) {
  const value = storageGet(key, null);
  return valid.includes(value) ? value : fallback;
}

function syncPressed(buttons, isActive) {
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
function isLightTheme(theme, kdeTheme, userThemes = {}) {
  if (theme === KDE_SYNC_THEME) return kdeTheme ? !kdeTheme.dark : false;
  // A user theme carries its own dark flag; it is not in LIGHT_THEMES and
  // never can be, since that set is fixed at build time.
  if (userThemes[theme]) return !userThemes[theme].dark;
  return LIGHT_THEMES.has(theme);
}

export class AppearanceManager {
  constructor() {
    this.theme = loadChoice('theme', THEME_KEYS, 'dark');
    // Populated from main: the initial getKdeTheme() read, then every
    // onKdeThemeChanged push. Null means "no KDE palette available", which
    // is the normal case away from Plasma.
    this.kdeTheme = null;
    this.unsubscribeKdeTheme = null;
    // key -> { name, dark, tokens }, loaded from main. Empty is the norm.
    this.userThemes = {};
    this.density = loadChoice('density', DENSITIES, 'cozy');
    this.effects = loadChoice('effects', EFFECTS, 'auto');
    this.fontScale = loadNumber('fontScale', FONT_SCALE);
    this.zoom = loadNumber('zoomFactor', ZOOM);
    // Cached NodeLists so apply* never re-walks the document on every toggle.
    this.themeButtons = null;
    this.densityButtons = null;
    this.effectsButtons = null;
    this.themeApplyGeneration = 0;
  }

  init() {
    this.renderThemeCards();
    this.cacheOptionButtons();
    this.applyTheme();
    this.applyDensity();
    this.applyEffects();
    this.applyFontScale();
    this.applyZoom();
    this.bindControls();
    this.bindShortcuts();
    this.initKdeSync();
    this.initUserThemes();
  }

  // Pull the current KDE palette once, then follow it. Both halves are
  // no-ops away from Plasma: getKdeTheme resolves to a null theme and the
  // watcher never fires.
  initKdeSync() {
    const api = globalThis.api;
    if (!api?.getKdeTheme) return;

    api.getKdeTheme()
      .then(result => {
        if (result?.success && result.theme) this.setKdeTheme(result.theme);
      })
      .catch(() => { /* sync is cosmetic; failing to read it changes nothing */ });

    this.unsubscribeKdeTheme = api.onKdeThemeChanged?.(theme => this.setKdeTheme(theme)) ?? null;
  }

  setKdeTheme(theme) {
    this.kdeTheme = theme;
    // Only restyle if the user is actually on kde-sync. Tracking the palette
    // regardless means switching to kde-sync later is instant rather than
    // waiting for the next colour-scheme change.
    if (this.theme === KDE_SYNC_THEME) this.applyTheme();
  }

  // kde-sync's palette cannot live in the stylesheet — it is whatever the
  // user's colour scheme says today — so it is set as inline custom
  // properties, which override the [data-theme="kde-sync"] fallback block.
  // Values are validated as literal #rrggbb in main before they get here.
  // Which [data-theme="…"] block actually backs a theme key. Built-ins back
  // themselves; a user theme borrows the built-in matching its dark flag.
  domThemeFor(theme) {
    const user = this.userThemes[theme];
    if (!user) return theme;
    return user.dark ? 'dark' : 'light';
  }

  // Pull user theme files via main (the renderer has no fs). Re-applies the
  // saved theme afterwards: a user theme could not be validated at
  // construction time, because the roster had not been loaded yet.
  async initUserThemes() {
    const api = globalThis.api;
    if (!api?.getUserThemes) return;
    let result;
    try {
      result = await api.getUserThemes();
    } catch {
      return; // themes are cosmetic; failing to list them changes nothing
    }
    if (!result?.success || !result.themes) return;

    // A user file must never redefine a built-in. main deliberately does not
    // know the built-in roster, so the refusal happens here, where THEME_META
    // is the source of truth.
    this.userThemes = Object.fromEntries(
      Object.entries(result.themes).filter(([key]) => !THEME_KEYS.includes(key))
    );
    if (Object.keys(this.userThemes).length === 0) return;

    this.renderThemeCards();
    const saved = storageGet('theme', null);
    if (saved && this.userThemes[saved]) this.setTheme(saved);
    else this.applyTheme();
  }

  // Layer a user theme's palette over its base as inline custom properties.
  applyUserThemeTokens() {
    const style = document.body.style;
    // Cleared unconditionally so switching back to a built-in does not leave
    // the previous user theme's colours painted over it.
    for (const cssVar of Object.values(USER_TOKEN_TO_CSS_VAR)) style.removeProperty(cssVar);
    const user = this.userThemes[this.theme];
    if (!user) return;
    for (const [token, value] of Object.entries(user.tokens)) {
      const cssVar = USER_TOKEN_TO_CSS_VAR[token];
      if (cssVar) style.setProperty(cssVar, value);
    }
  }

  applyKdeTokens() {
    const style = document.body.style;
    // Always clear first: switching away from kde-sync must not leave the
    // desktop's colours inline, overriding the theme the user just picked.
    for (const cssVar of Object.values(KDE_TOKEN_TO_CSS_VAR)) style.removeProperty(cssVar);
    if (this.theme !== KDE_SYNC_THEME || !this.kdeTheme) return;
    for (const key of KDE_TOKEN_KEYS) {
      const value = this.kdeTheme.tokens[key];
      if (value) style.setProperty(KDE_TOKEN_TO_CSS_VAR[key], value);
    }
  }

  destroy() {
    this.unsubscribeKdeTheme?.();
    this.unsubscribeKdeTheme = null;
  }

  // Theme cards paint themselves with their own palette: each card carries the
  // theme's data-theme attribute, so the [data-theme="…"] CSS block scopes its
  // custom properties to the card. No palette values are duplicated in JS.
  renderThemeCards() {
    const container = document.getElementById('theme-cards');
    if (!container) return;
    container.innerHTML = THEME_GROUPS.map(group => {
      const cards = THEME_META
        .filter(meta => meta.group === group.id)
        .map(meta => `
          <button type="button" class="theme-card" data-theme-option="${meta.key}" data-theme="${meta.key}" aria-pressed="false">
            <span class="theme-card-dots" aria-hidden="true">
              <i class="dot dot-primary"></i><i class="dot dot-accent"></i><i class="dot dot-success"></i><i class="dot dot-warning"></i><i class="dot dot-danger"></i>
            </span>
            <span class="theme-card-name">${meta.label}</span>
          </button>`)
        .join('');
      return `<h4 class="theme-group-label">${t(group.labelKey)}</h4><div class="theme-card-grid">${cards}</div>`;
    }).join('');
    container.insertAdjacentHTML('beforeend', this.userThemeCardsHtml());
    this.cacheOptionButtons();
    syncPressed(this.themeButtons, btn => btn.dataset.themeOption === this.theme);
  }

  // User theme cards cannot paint themselves from a CSS block the way the
  // built-in cards do — there isn't one — so their preview colours are
  // written inline from the same validated tokens the body would get.
  userThemeCardsHtml() {
    const keys = Object.keys(this.userThemes);
    if (keys.length === 0) return '';
    const cards = keys.map(key => {
      const { name, dark, tokens } = this.userThemes[key];
      const inline = Object.entries(tokens)
        .map(([token, value]) => (USER_TOKEN_TO_CSS_VAR[token] ? `${USER_TOKEN_TO_CSS_VAR[token]}:${value}` : ''))
        .filter(Boolean)
        .join(';');
      // escapeHtml on the name: it comes from a user-authored file, and this
      // is the one place a theme file's text reaches innerHTML.
      return `
        <button type="button" class="theme-card" data-theme-option="${escapeHtml(key)}" data-theme="${dark ? 'dark' : 'light'}" style="${escapeHtml(inline)}" aria-pressed="false">
          <span class="theme-card-dots" aria-hidden="true">
            <i class="dot dot-primary"></i><i class="dot dot-accent"></i><i class="dot dot-success"></i><i class="dot dot-warning"></i><i class="dot dot-danger"></i>
          </span>
          <span class="theme-card-name">${escapeHtml(name)}</span>
        </button>`;
    }).join('');
    return `<h4 class="theme-group-label">${t('themeGroupUser')}</h4><div class="theme-card-grid">${cards}</div>`;
  }

  // Group labels are translated, so a language switch re-renders the cards.
  localize() {
    this.renderThemeCards();
  }

  cacheOptionButtons() {
    this.themeButtons = document.querySelectorAll('[data-theme-option]');
    this.densityButtons = document.querySelectorAll('[data-density-option]');
    this.effectsButtons = document.querySelectorAll('[data-effects-option]');
  }

  // --- Theme -----------------------------------------------------------------

  setTheme(theme) {
    // User theme keys are valid too, but only once their roster has loaded —
    // before that a saved user theme simply does not resolve, and
    // initUserThemes re-applies it when it does.
    if (!THEME_KEYS.includes(theme) && !this.userThemes[theme]) return;
    this.theme = theme;
    storageSet('theme', theme);
    this.applyTheme();
  }

  applyTheme() {
    // Theme attributes must land on a live <body>; defer until the DOM is ready
    // so early init cannot race with document parse.
    if (!document.body) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.applyTheme(), { once: true });
      }
      return;
    }
    const generation = ++this.themeApplyGeneration;
    const theme = this.theme;
    const apply = () => {
      // Drop superseded frames so rapid theme clicks cannot apply out of order.
      if (generation !== this.themeApplyGeneration) return;
      // A user theme has no [data-theme="…"] block of its own, so the
      // attribute names a built-in base (picked by its dark flag) and the
      // file's colours are layered over it as inline custom properties.
      // Setting data-theme to the user key directly would match no CSS block
      // at all and leave the window with no palette whatsoever.
      document.body.setAttribute('data-theme', this.domThemeFor(theme));
      // The monitor's fixed-accent styles need to know whether they are sitting on
      // a light background, so they can stand down and let the theme's own primary
      // through instead of painting neon green onto white paper.
      document.body.setAttribute('data-theme-light', String(isLightTheme(theme, this.kdeTheme, this.userThemes)));
      this.applyKdeTokens();
      this.applyUserThemeTokens();
      const buttons = this.themeButtons ?? document.querySelectorAll('[data-theme-option]');
      syncPressed(buttons, btn => btn.dataset.themeOption === theme);
    };
    // Double-rAF lets the browser finish any pending layout before palette swap,
    // reducing flash when the user clicks through themes quickly.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(apply));
    } else {
      apply();
    }
  }

  // --- Density ---------------------------------------------------------------

  setDensity(density) {
    if (!DENSITIES.includes(density)) return;
    this.density = density;
    storageSet('density', density);
    this.applyDensity();
  }

  applyDensity() {
    document.body.setAttribute('data-density', this.density);
    const buttons = this.densityButtons ?? document.querySelectorAll('[data-density-option]');
    syncPressed(buttons, btn => btn.dataset.densityOption === this.density);
  }

  // --- Effects ---------------------------------------------------------------

  setEffects(effects) {
    if (!EFFECTS.includes(effects)) return;
    this.effects = effects;
    storageSet('effects', effects);
    this.applyEffects();
  }

  applyEffects() {
    document.body.setAttribute('data-effects', this.effects);
    const buttons = this.effectsButtons ?? document.querySelectorAll('[data-effects-option]');
    syncPressed(buttons, btn => btn.dataset.effectsOption === this.effects);
  }

  // --- Font scale (letter size only; layout spacing stays put) ---------------

  setFontScale(scale) {
    this.fontScale = Math.min(FONT_SCALE.max, Math.max(FONT_SCALE.min, scale));
    storageSet('fontScale', String(this.fontScale));
    this.applyFontScale();
  }

  applyFontScale() {
    document.documentElement.style.setProperty('--font-scale', this.fontScale);
    const label = document.getElementById('font-scale-label');
    if (label) label.textContent = `${Math.round(this.fontScale * 100)}%`;
  }

  // --- Zoom (whole UI, via Chromium's zoom factor) ----------------------------

  setZoom(factor) {
    this.zoom = Math.round(Math.min(ZOOM.max, Math.max(ZOOM.min, factor)) * 10) / 10;
    storageSet('zoomFactor', String(this.zoom));
    this.applyZoom();
  }

  applyZoom() {
    window.api?.setZoomFactor?.(this.zoom);
    const label = document.getElementById('zoom-label');
    if (label) label.textContent = `${Math.round(this.zoom * 100)}%`;
  }

  // --- Wiring ------------------------------------------------------------------

  bindControls() {
    this.cacheOptionButtons();

    // Theme cards are re-rendered on language change, so the click handler is
    // delegated to their stable container instead of bound per card.
    document.getElementById('theme-cards')?.addEventListener('click', (e) => {
      const card = e.target.closest('[data-theme-option]');
      if (card) this.setTheme(card.dataset.themeOption);
    });
    for (const btn of this.densityButtons) {
      btn.addEventListener('click', () => this.setDensity(btn.dataset.densityOption));
    }
    for (const btn of this.effectsButtons) {
      btn.addEventListener('click', () => this.setEffects(btn.dataset.effectsOption));
    }

    const fontActions = {
      dec: () => this.setFontScale(this.fontScale - FONT_SCALE.step),
      inc: () => this.setFontScale(this.fontScale + FONT_SCALE.step),
      reset: () => this.setFontScale(FONT_SCALE.initial)
    };
    document.querySelectorAll('[data-font-action]').forEach(btn => {
      btn.addEventListener('click', () => fontActions[btn.dataset.fontAction]?.());
    });

    const zoomActions = {
      dec: () => this.setZoom(this.zoom - ZOOM.step),
      inc: () => this.setZoom(this.zoom + ZOOM.step),
      reset: () => this.setZoom(ZOOM.initial)
    };
    document.querySelectorAll('[data-zoom-action]').forEach(btn => {
      btn.addEventListener('click', () => zoomActions[btn.dataset.zoomAction]?.());
    });

    this.bindPreferenceToggles();
  }

  // Generic persisted boolean preferences ([data-pref-toggle]). Consumers read
  // them from storage (e.g. the smart-tooltip positioning in gui-renderer), so
  // toggling here only has to persist the value and reflect pressed state.
  bindPreferenceToggles() {
    document.querySelectorAll('[data-pref-toggle]').forEach(btn => {
      const key = btn.dataset.prefToggle;
      const fallback = btn.dataset.prefDefault === 'true';
      const isOn = () => {
        const saved = storageGet(key, null);
        return saved === null ? fallback : saved === 'true';
      };
      const reflect = (on) => {
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
      };
      reflect(isOn());
      btn.addEventListener('click', () => {
        const next = !isOn();
        storageSet(key, String(next));
        reflect(next);
        // Hide any open tooltips so stale positioning never lingers.
        document.querySelectorAll('.service-tooltip.visible').forEach(tip => {
          tip.classList.remove('visible', 'bottom', 'top', 'smart-overlay');
        });
      });
    });
  }

  bindShortcuts() {
    // Use KeyboardEvent.code so zoom shortcuts work across keyboard layouts.
    window.addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        e.preventDefault();
        this.setZoom(this.zoom + ZOOM.step);
      } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        this.setZoom(this.zoom - ZOOM.step);
      } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault();
        this.setZoom(ZOOM.initial);
      }
    });
  }

}
