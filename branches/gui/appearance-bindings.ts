// Preference setters and control bindings for AppearanceManager.
import { storageGet, storageSet } from './storage.js';
import {
  DENSITIES,
  EFFECTS,
  FONT_SCALE,
  ZOOM,
  syncPressed,
  type Density,
  type Effects,
} from './appearance-theme.js';

export type AppearancePrefsHost = {
  density: string;
  effects: string;
  fontScale: number;
  zoom: number;
  densityButtons: NodeListOf<HTMLElement> | null;
  effectsButtons: NodeListOf<HTMLElement> | null;
  readonly lifecycle: AbortController;
  setTheme(theme: unknown): void;
  setDensity(density: unknown): void;
  setEffects(effects: unknown): void;
  setFontScale(scale: unknown): void;
  setZoom(factor: unknown): void;
  cacheOptionButtons(): void;
  bindPreferenceToggles(): void;
};

export function setDensity(host: AppearancePrefsHost, density: unknown): void {
  if (typeof density !== 'string') return;
  if (!(DENSITIES as readonly string[]).includes(density)) return;
  host.density = density as Density;
  storageSet('density', density);
  applyDensity(host);
}

export function applyDensity(host: AppearancePrefsHost): void {
  document.body.setAttribute('data-density', host.density);
  const buttons = host.densityButtons ?? document.querySelectorAll<HTMLElement>('[data-density-option]');
  syncPressed(buttons, (btn) => btn.dataset.densityOption === host.density);
}

export function setEffects(host: AppearancePrefsHost, effects: unknown): void {
  if (typeof effects !== 'string') return;
  if (!(EFFECTS as readonly string[]).includes(effects)) return;
  host.effects = effects as Effects;
  storageSet('effects', effects);
  applyEffects(host);
}

export function applyEffects(host: AppearancePrefsHost): void {
  document.body.setAttribute('data-effects', host.effects);
  const buttons = host.effectsButtons ?? document.querySelectorAll<HTMLElement>('[data-effects-option]');
  syncPressed(buttons, (btn) => btn.dataset.effectsOption === host.effects);
}

export function setFontScale(host: AppearancePrefsHost, scale: unknown): void {
  const n = typeof scale === 'number' ? scale : Number(scale);
  if (!Number.isFinite(n)) return;
  host.fontScale = Math.min(FONT_SCALE.max, Math.max(FONT_SCALE.min, n));
  storageSet('fontScale', String(host.fontScale));
  applyFontScale(host);
}

export function applyFontScale(host: AppearancePrefsHost): void {
  document.documentElement.style.setProperty('--font-scale', String(host.fontScale));
  const label = document.getElementById('font-scale-label');
  if (label) label.textContent = `${Math.round(host.fontScale * 100)}%`;
}

export function setZoom(host: AppearancePrefsHost, factor: unknown): void {
  const n = typeof factor === 'number' ? factor : Number(factor);
  if (!Number.isFinite(n)) return;
  host.zoom = Math.round(Math.min(ZOOM.max, Math.max(ZOOM.min, n)) * 10) / 10;
  storageSet('zoomFactor', String(host.zoom));
  applyZoom(host);
}

export function applyZoom(host: AppearancePrefsHost): void {
  window.api?.setZoomFactor?.(host.zoom);
  const label = document.getElementById('zoom-label');
  if (label) label.textContent = `${Math.round(host.zoom * 100)}%`;
}

export function bindControls(host: AppearancePrefsHost): void {
  host.cacheOptionButtons();

  // Theme cards are re-rendered on language change, so the click handler is
  // delegated to their stable container instead of bound per card.
  const { signal } = host.lifecycle;
  document.getElementById('theme-cards')?.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const card = e.target.closest<HTMLElement>('[data-theme-option]');
    if (card) host.setTheme(card.dataset.themeOption);
  }, { signal });
  for (const btn of host.densityButtons ?? []) {
    btn.addEventListener('click', () => host.setDensity(btn.dataset.densityOption), { signal });
  }
  for (const btn of host.effectsButtons ?? []) {
    btn.addEventListener('click', () => host.setEffects(btn.dataset.effectsOption), { signal });
  }

  const fontActions: Readonly<Record<string, () => void>> = {
    dec: () => host.setFontScale(host.fontScale - FONT_SCALE.step),
    inc: () => host.setFontScale(host.fontScale + FONT_SCALE.step),
    reset: () => host.setFontScale(FONT_SCALE.initial),
  };
  document.querySelectorAll<HTMLElement>('[data-font-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.fontAction;
      if (key) fontActions[key]?.();
    }, { signal });
  });

  const zoomActions: Readonly<Record<string, () => void>> = {
    dec: () => host.setZoom(host.zoom - ZOOM.step),
    inc: () => host.setZoom(host.zoom + ZOOM.step),
    reset: () => host.setZoom(ZOOM.initial),
  };
  document.querySelectorAll<HTMLElement>('[data-zoom-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.zoomAction;
      if (key) zoomActions[key]?.();
    }, { signal });
  });

  host.bindPreferenceToggles();
}

export function bindPreferenceToggles(_host: AppearancePrefsHost): void {
  const { signal } = _host.lifecycle;
  document.querySelectorAll<HTMLElement>('[data-pref-toggle]').forEach((btn) => {
    const key = btn.dataset.prefToggle;
    if (!key) return;
    const fallback = btn.dataset.prefDefault === 'true';
    const isOn = (): boolean => {
      const saved = storageGet(key, null);
      return saved === null ? fallback : saved === 'true';
    };
    const reflect = (on: boolean): void => {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    };
    reflect(isOn());
    btn.addEventListener('click', () => {
      const next = !isOn();
      storageSet(key, String(next));
      reflect(next);
      // Hide any open tooltips so stale positioning never lingers.
      document.querySelectorAll('.service-tooltip.visible').forEach((tip) => {
        tip.classList.remove('visible', 'bottom', 'top', 'smart-overlay');
      });
    }, { signal });
  });
}

export function bindShortcuts(host: AppearancePrefsHost): void {
  // Use KeyboardEvent.code so zoom shortcuts work across keyboard layouts.
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Equal' || e.code === 'NumpadAdd') {
      e.preventDefault();
      host.setZoom(host.zoom + ZOOM.step);
    } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      host.setZoom(host.zoom - ZOOM.step);
    } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
      e.preventDefault();
      host.setZoom(ZOOM.initial);
    }
  }, { signal: host.lifecycle.signal });
}
