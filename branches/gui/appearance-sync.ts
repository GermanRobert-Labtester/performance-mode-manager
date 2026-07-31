// KDE / user-theme token application and roster loading for AppearanceManager.
import {
  KDE_TOKEN_KEYS,
  asKdeTheme,
  asUserThemes,
  type KdeTheme,
  type UserTheme,
} from '../shared/ipc-validators/theme.js';
import { storageGet } from './storage.js';
import {
  KDE_SYNC_THEME,
  KDE_TOKEN_TO_CSS_VAR,
  THEME_KEYS,
  USER_TOKEN_TO_CSS_VAR,
} from './appearance-theme.js';

export type AppearanceSyncHost = {
  theme: string;
  kdeTheme: KdeTheme | null;
  userThemes: Record<string, UserTheme>;
  unsubscribeKdeTheme: (() => void) | null;
  setKdeTheme(theme: KdeTheme): void;
  setTheme(theme: unknown): void;
  applyTheme(): void;
  renderThemeCards(): void;
};

function userCssVar(token: string): string | undefined {
  for (const [candidate, cssVar] of Object.entries(USER_TOKEN_TO_CSS_VAR)) {
    if (candidate === token) return cssVar;
  }
  return undefined;
}

function kdeCssVar(token: string): string | undefined {
  for (const [candidate, cssVar] of Object.entries(KDE_TOKEN_TO_CSS_VAR)) {
    if (candidate === token) return cssVar;
  }
  return undefined;
}

export function applyUserThemeTokens(host: AppearanceSyncHost): void {
  const style = document.body.style;
  // Cleared unconditionally so switching back to a built-in does not leave
  // the previous user theme's colours painted over it.
  for (const cssVar of Object.values(USER_TOKEN_TO_CSS_VAR)) style.removeProperty(cssVar);
  const user = host.userThemes[host.theme];
  if (!user) return;
  for (const [token, value] of Object.entries(user.tokens)) {
    const cssVar = userCssVar(token);
    if (cssVar) style.setProperty(cssVar, value);
  }
}

export function applyKdeTokens(host: AppearanceSyncHost): void {
  const style = document.body.style;
  // Always clear first: switching away from kde-sync must not leave the
  // desktop's colours inline, overriding the theme the user just picked.
  for (const cssVar of Object.values(KDE_TOKEN_TO_CSS_VAR)) style.removeProperty(cssVar);
  if (host.theme !== KDE_SYNC_THEME || !host.kdeTheme) return;
  for (const key of KDE_TOKEN_KEYS) {
    const value = host.kdeTheme.tokens[key];
    const cssVar = kdeCssVar(key);
    if (value && cssVar) style.setProperty(cssVar, value);
  }
}

// Pull the current KDE palette once, then follow it. Both halves are
// no-ops away from Plasma: getKdeTheme resolves to a null theme and the
// watcher never fires.
export function initKdeSync(host: AppearanceSyncHost): void {
  const api = window.api;
  if (!api?.getKdeTheme) return;

  api.getKdeTheme()
    .then((result) => {
      if (typeof result !== 'object' || result === null) return;
      const success = Reflect.get(result, 'success');
      const theme = asKdeTheme(Reflect.get(result, 'theme'));
      if (success === true && theme) host.setKdeTheme(theme);
    })
    .catch(() => { /* sync is cosmetic; failing to read it changes nothing */ });

  host.unsubscribeKdeTheme = api.onKdeThemeChanged?.((theme: unknown) => {
    const safe = asKdeTheme(theme);
    if (safe) host.setKdeTheme(safe);
  }) ?? null;
}

// Pull user theme files via main (the renderer has no fs). Re-applies the
// saved theme afterwards: a user theme could not be validated at
// construction time, because the roster had not been loaded yet.
export async function initUserThemes(host: AppearanceSyncHost): Promise<void> {
  const api = window.api;
  if (!api?.getUserThemes) return;
  let result: unknown;
  try {
    result = await api.getUserThemes();
  } catch {
    return; // themes are cosmetic; failing to list them changes nothing
  }
  if (typeof result !== 'object' || result === null || Reflect.get(result, 'success') !== true) return;
  const themes = asUserThemes(Reflect.get(result, 'themes'));

  // A user file must never redefine a built-in. main deliberately does not
  // know the built-in roster, so the refusal happens here, where THEME_META
  // is the source of truth.
  host.userThemes = Object.fromEntries(
    Object.entries(themes).filter(([key]) => !THEME_KEYS.includes(key)),
  );
  if (Object.keys(host.userThemes).length === 0) return;

  host.renderThemeCards();
  const saved = storageGet('theme', null);
  if (saved && host.userThemes[saved]) host.setTheme(saved);
  else host.applyTheme();
}

export function domThemeFor(
  theme: string,
  userThemes: Record<string, UserTheme>,
): string {
  const user = userThemes[theme];
  if (!user) return theme;
  return user.dark ? 'dark' : 'light';
}
