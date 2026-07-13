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

export const THEME_KEYS = [
  'dark', 'light', 'neon', 'nord', 'dracula', 'solarized', 'cyberpunk',
  'tokyo-night', 'gruvbox', 'catppuccin', 'monokai', 'one-dark', 'rose-pine',
  'everforest', 'ayu-mirage', 'paper', 'synthwave', 'kanagawa', 'matrix',
  'amber-crt', 'monochrome', 'high-contrast', 'no-color'
];

const DENSITIES = ['compact', 'cozy', 'spacious'];
// 'auto' follows the OS prefers-reduced-motion setting; the explicit choices override it.
const EFFECTS = ['auto', 'full', 'reduced'];

const FONT_SCALE = { min: 0.8, max: 1.4, step: 0.1, initial: 1 };
const ZOOM = { min: 0.6, max: 2.0, step: 0.1, initial: 1 };

function loadNumber(key, { min, max, initial }) {
  const value = parseFloat(localStorage.getItem(key));
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : initial;
}

function loadChoice(key, valid, fallback) {
  const value = localStorage.getItem(key);
  return valid.includes(value) ? value : fallback;
}

export class AppearanceManager {
  constructor() {
    this.theme = loadChoice('theme', THEME_KEYS, 'dark');
    this.density = loadChoice('density', DENSITIES, 'cozy');
    this.effects = loadChoice('effects', EFFECTS, 'auto');
    this.fontScale = loadNumber('fontScale', FONT_SCALE);
    this.zoom = loadNumber('zoomFactor', ZOOM);
  }

  init() {
    this.applyTheme();
    this.applyDensity();
    this.applyEffects();
    this.applyFontScale();
    this.applyZoom();
    this.bindControls();
    this.bindShortcuts();
  }

  // --- Theme -----------------------------------------------------------------

  setTheme(theme) {
    if (!THEME_KEYS.includes(theme) && theme !== 'auto') return;
    this.theme = theme;
    localStorage.setItem('theme', theme);
    this.applyTheme();
  }

  applyTheme() {
    document.body.setAttribute('data-theme', this.theme);
    // The monitor's fixed-accent styles need to know whether they are sitting on
    // a light background, so they can stand down and let the theme's own primary
    // through instead of painting neon green onto white paper.
    document.body.setAttribute('data-theme-light', String(LIGHT_THEMES.has(this.theme)));
    document.querySelectorAll('[data-theme-option]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.themeOption === this.theme);
    });
  }

  // --- Density ---------------------------------------------------------------

  setDensity(density) {
    if (!DENSITIES.includes(density)) return;
    this.density = density;
    localStorage.setItem('density', density);
    this.applyDensity();
  }

  applyDensity() {
    document.body.setAttribute('data-density', this.density);
    document.querySelectorAll('[data-density-option]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.densityOption === this.density);
    });
  }

  // --- Effects ---------------------------------------------------------------

  setEffects(effects) {
    if (!EFFECTS.includes(effects)) return;
    this.effects = effects;
    localStorage.setItem('effects', effects);
    this.applyEffects();
  }

  applyEffects() {
    document.body.setAttribute('data-effects', this.effects);
    document.querySelectorAll('[data-effects-option]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.effectsOption === this.effects);
    });
  }

  // --- Font scale (letter size only; layout spacing stays put) ---------------

  setFontScale(scale) {
    this.fontScale = Math.min(FONT_SCALE.max, Math.max(FONT_SCALE.min, scale));
    localStorage.setItem('fontScale', String(this.fontScale));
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
    localStorage.setItem('zoomFactor', String(this.zoom));
    this.applyZoom();
  }

  applyZoom() {
    window.api?.setZoomFactor?.(this.zoom);
    const label = document.getElementById('zoom-label');
    if (label) label.textContent = `${Math.round(this.zoom * 100)}%`;
  }

  // --- Wiring ------------------------------------------------------------------

  bindControls() {
    document.querySelectorAll('[data-theme-option]').forEach(btn => {
      btn.addEventListener('click', () => this.setTheme(btn.dataset.themeOption));
    });
    document.querySelectorAll('[data-density-option]').forEach(btn => {
      btn.addEventListener('click', () => this.setDensity(btn.dataset.densityOption));
    });
    document.querySelectorAll('[data-effects-option]').forEach(btn => {
      btn.addEventListener('click', () => this.setEffects(btn.dataset.effectsOption));
    });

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
  }

  bindShortcuts() {
    // Standard browser zoom keys: Ctrl+= / Ctrl+- / Ctrl+0.
    window.addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        this.setZoom(this.zoom + ZOOM.step);
      } else if (e.key === '-') {
        e.preventDefault();
        this.setZoom(this.zoom - ZOOM.step);
      } else if (e.key === '0') {
        e.preventDefault();
        this.setZoom(ZOOM.initial);
      }
    });
  }

  // --- Additional Settings ----------------------------------------------------
  // This method allows other components to register additional settings
  // that aren't part of the core appearance system but should persist.
  
  addSetting(setting) {
    // For now, just ensure the setting exists in localStorage with its default
    if (localStorage.getItem(setting.id) === null) {
      localStorage.setItem(setting.id, String(setting.defaultValue));
    }
    
    // In a full implementation, this would also:
    // 1. Add UI controls to the appearance panel
    // 2. Bind event listeners
    // 3. Manage state changes
    // For this enhancement, we're keeping it simple and letting
    // the calling code (gui-renderer.js) handle the UI.
  }
}
