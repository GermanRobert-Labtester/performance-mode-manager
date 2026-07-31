// Theme card HTML rendering for AppearanceManager.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import {
  THEME_GROUPS,
  THEME_META,
  syncPressed,
  USER_TOKEN_TO_CSS_VAR,
} from './appearance-theme.js';
import type { UserTheme } from '../shared/ipc-validators/theme.js';

export type AppearanceCardsHost = {
  theme: string;
  userThemes: Record<string, UserTheme>;
  themeButtons: NodeListOf<HTMLElement> | null;
  cacheOptionButtons(): void;
};

function userCssVar(token: string): string | undefined {
  for (const [candidate, cssVar] of Object.entries(USER_TOKEN_TO_CSS_VAR)) {
    if (candidate === token) return cssVar;
  }
  return undefined;
}

export function userThemeCardsHtml(userThemes: Record<string, UserTheme>): string {
  const keys = Object.keys(userThemes);
  if (keys.length === 0) return '';
  const cards = keys.map((key) => {
    const userTheme = userThemes[key];
    if (!userTheme) return '';
    const { name, dark, tokens } = userTheme;
    const inline = Object.entries(tokens)
      .map(([token, value]) => {
        const cssVar = userCssVar(token);
        return cssVar ? `${cssVar}:${value}` : '';
      })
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

export function renderThemeCards(host: AppearanceCardsHost): void {
  const container = document.getElementById('theme-cards');
  if (!container) return;
  container.innerHTML = THEME_GROUPS.map((group) => {
    const cards = THEME_META
      .filter((meta) => meta.group === group.id)
      .map((meta) => `
          <button type="button" class="theme-card" data-theme-option="${meta.key}" data-theme="${meta.key}" aria-pressed="false">
            <span class="theme-card-dots" aria-hidden="true">
              <i class="dot dot-primary"></i><i class="dot dot-accent"></i><i class="dot dot-success"></i><i class="dot dot-warning"></i><i class="dot dot-danger"></i>
            </span>
            <span class="theme-card-name">${meta.label}</span>
          </button>`)
      .join('');
    return `<h4 class="theme-group-label">${t(group.labelKey)}</h4><div class="theme-card-grid">${cards}</div>`;
  }).join('');
  container.insertAdjacentHTML('beforeend', userThemeCardsHtml(host.userThemes));
  host.cacheOptionButtons();
  if (host.themeButtons) {
    syncPressed(host.themeButtons, (btn) => btn.dataset.themeOption === host.theme);
  }
}
