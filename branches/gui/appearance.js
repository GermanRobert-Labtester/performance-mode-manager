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
import { storageGet, storageSet } from './storage.js';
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
  { key: 'no-color', label: 'No Color', group: 'terminal' }
]);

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

export class AppearanceManager {
  constructor() {
    this.theme = loadChoice('theme', THEME_KEYS, 'dark');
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
    this.cacheOptionButtons();
    syncPressed(this.themeButtons, btn => btn.dataset.themeOption === this.theme);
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
    if (!THEME_KEYS.includes(theme) && theme !== 'auto') return;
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
      document.body.setAttribute('data-theme', theme);
      // The monitor's fixed-accent styles need to know whether they are sitting on
      // a light background, so they can stand down and let the theme's own primary
      // through instead of painting neon green onto white paper.
      document.body.setAttribute('data-theme-light', String(LIGHT_THEMES.has(theme)));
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
