// Appearance manager: owns every visual preference (color theme, layout
// density, effect intensity, font scale, zoom) and persists them.
//
// Each preference maps to an attribute or variable the stylesheet reacts to:
//   theme    -> body[data-theme]     (color palette)
//   density  -> body[data-density]   (spacing/sizing tokens)
//   effects  -> body[data-effects]   (animations/shadows on or off)
//   font     -> --font-scale         (letter size, layout untouched)
//   zoom     -> webFrame zoom factor (everything scales, via preload)

import type { KdeTheme, UserTheme } from '../shared/ipc-validators/theme.js';
import { storageSet } from './storage.js';
import {
  DENSITIES,
  EFFECTS,
  FONT_SCALE,
  KDE_SYNC_THEME,
  THEME_KEYS,
  ZOOM,
  isLightTheme,
  loadChoice,
  loadNumber,
  syncPressed,
  type Density,
  type Effects,
} from './appearance-theme.js';
import {
  bindControls as bindControlsImpl,
  bindPreferenceToggles as bindPreferenceTogglesImpl,
  bindShortcuts as bindShortcutsImpl,
  setDensity as setDensityImpl,
  applyDensity as applyDensityImpl,
  setEffects as setEffectsImpl,
  applyEffects as applyEffectsImpl,
  setFontScale as setFontScaleImpl,
  applyFontScale as applyFontScaleImpl,
  setZoom as setZoomImpl,
  applyZoom as applyZoomImpl,
} from './appearance-bindings.js';
import {
  renderThemeCards as renderThemeCardsImpl,
  userThemeCardsHtml as userThemeCardsHtmlImpl,
} from './appearance-cards.js';
import {
  applyKdeTokens,
  applyUserThemeTokens,
  domThemeFor,
  initKdeSync,
  initUserThemes,
} from './appearance-sync.js';

export {
  THEME_META,
  KDE_SYNC_THEME,
  THEME_KEYS,
  KDE_TOKEN_TO_CSS_VAR,
  USER_TOKEN_TO_CSS_VAR,
} from './appearance-theme.js';

export class AppearanceManager {
  theme: string;
  kdeTheme: KdeTheme | null = null;
  unsubscribeKdeTheme: (() => void) | null = null;
  userThemes: Record<string, UserTheme> = {};
  density: Density;
  effects: Effects;
  fontScale: number;
  zoom: number;
  themeButtons: NodeListOf<HTMLElement> | null = null;
  densityButtons: NodeListOf<HTMLElement> | null = null;
  effectsButtons: NodeListOf<HTMLElement> | null = null;
  themeApplyGeneration = 0;
  readonly lifecycle = new AbortController();

  constructor() {
    this.theme = loadChoice('theme', THEME_KEYS, 'dark');
    this.density = loadChoice('density', DENSITIES, 'cozy');
    this.effects = loadChoice('effects', EFFECTS, 'auto');
    this.fontScale = loadNumber('fontScale', FONT_SCALE);
    this.zoom = loadNumber('zoomFactor', ZOOM);
  }

  init(): void {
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
    void this.initUserThemes();
  }

  initKdeSync(): void {
    initKdeSync(this);
  }

  setKdeTheme(theme: KdeTheme): void {
    this.kdeTheme = theme;
    if (this.theme === KDE_SYNC_THEME) this.applyTheme();
  }

  domThemeFor(theme: string): string {
    return domThemeFor(theme, this.userThemes);
  }

  async initUserThemes(): Promise<void> {
    await initUserThemes(this);
  }

  applyUserThemeTokens(): void {
    applyUserThemeTokens(this);
  }

  applyKdeTokens(): void {
    applyKdeTokens(this);
  }

  destroy(): void {
    this.lifecycle.abort();
    this.unsubscribeKdeTheme?.();
    this.unsubscribeKdeTheme = null;
  }

  renderThemeCards(): void {
    renderThemeCardsImpl(this);
  }

  userThemeCardsHtml(): string {
    return userThemeCardsHtmlImpl(this.userThemes);
  }

  localize(): void {
    this.renderThemeCards();
  }

  cacheOptionButtons(): void {
    this.themeButtons = document.querySelectorAll<HTMLElement>('[data-theme-option]');
    this.densityButtons = document.querySelectorAll<HTMLElement>('[data-density-option]');
    this.effectsButtons = document.querySelectorAll<HTMLElement>('[data-effects-option]');
  }

  setTheme(theme: unknown): void {
    if (typeof theme !== 'string') return;
    if (!THEME_KEYS.includes(theme) && !this.userThemes[theme]) return;
    this.theme = theme;
    storageSet('theme', theme);
    this.applyTheme();
  }

  applyTheme(): void {
    if (!document.body) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.applyTheme(), { once: true });
      }
      return;
    }
    const generation = ++this.themeApplyGeneration;
    const theme = this.theme;
    const apply = (): void => {
      if (generation !== this.themeApplyGeneration) return;
      document.body.setAttribute('data-theme', this.domThemeFor(theme));
      document.body.setAttribute(
        'data-theme-light',
        String(isLightTheme(theme, this.kdeTheme, this.userThemes)),
      );
      this.applyKdeTokens();
      this.applyUserThemeTokens();
      const buttons = this.themeButtons ?? document.querySelectorAll<HTMLElement>('[data-theme-option]');
      syncPressed(buttons, (btn) => btn.dataset.themeOption === theme);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(apply));
    } else {
      apply();
    }
  }

  bindControls(): void {
    bindControlsImpl(this);
  }

  bindPreferenceToggles(): void {
    bindPreferenceTogglesImpl(this);
  }

  bindShortcuts(): void {
    bindShortcutsImpl(this);
  }

  setDensity(density: unknown): void {
    setDensityImpl(this, density);
  }

  applyDensity(): void {
    applyDensityImpl(this);
  }

  setEffects(effects: unknown): void {
    setEffectsImpl(this, effects);
  }

  applyEffects(): void {
    applyEffectsImpl(this);
  }

  setFontScale(scale: unknown): void {
    setFontScaleImpl(this, scale);
  }

  applyFontScale(): void {
    applyFontScaleImpl(this);
  }

  setZoom(factor: unknown): void {
    setZoomImpl(this, factor);
  }

  applyZoom(): void {
    applyZoomImpl(this);
  }
}
