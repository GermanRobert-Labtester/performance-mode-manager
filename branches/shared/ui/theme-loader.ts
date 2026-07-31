// Loads user-authored theme files from
// ~/.config/performance-mode-manager/themes/*.json.
//
// Everything here is written around one rule: these are files the app does
// not write. A user hand-edits them, copies them off a forum, or leaves a
// half-finished one behind. Not one of those cases may throw, hide the other
// themes, or stop startup — every failure is a skip with a warning naming
// the file, so the user can find out why their theme did not appear.

export {
  USER_THEME_KEYS,
  USER_THEME_OPTIONAL_KEYS,
  parseUserTheme,
  type UserThemeColorKey,
  type UserThemeOptionalColorKey,
  type UserThemePalette,
  type ParsedUserTheme,
  type ParseUserThemeResult,
} from './theme-parse.js';

export { MAX_USER_THEMES, loadUserThemes } from './theme-load.js';

// --- Distro accent ---------------------------------------------------------

export const DISTRO_ACCENTS = Object.freeze({
  fedora: '#51A2DA',
  debian: '#A81D33',
});

function distroAccentFor(key: string): string | null {
  if (key === 'fedora') return DISTRO_ACCENTS.fedora;
  if (key === 'debian') return DISTRO_ACCENTS.debian;
  return null;
}

/**
 * Parse the `KEY=value` lines of /etc/os-release.
 */
export function parseOsRelease(text: unknown): Record<string, string> {
  if (typeof text !== 'string' || text === '') return {};

  const fields: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    fields[key] = line.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
  }
  return fields;
}

/**
 * The brand accent for the running distro, if we know one.
 */
export function distroAccent(osReleaseText: unknown): string | null {
  const { ID, ID_LIKE } = parseOsRelease(osReleaseText);

  if (ID) {
    const accent = distroAccentFor(ID.toLowerCase());
    if (accent) return accent;
  }

  for (const like of String(ID_LIKE ?? '').toLowerCase().split(/\s+/).filter(Boolean)) {
    const accent = distroAccentFor(like);
    if (accent) return accent;
  }
  return null;
}

/**
 * Decide whether to apply the distro accent at startup.
 */
export function resolveStartupAccent({
  osRelease,
  hasSavedConfig = false,
  themeChosenByUser = false,
}: {
  osRelease?: unknown;
  hasSavedConfig?: boolean;
  themeChosenByUser?: boolean;
} = {}): string | null {
  if (hasSavedConfig || themeChosenByUser) return null;
  return distroAccent(osRelease);
}

/**
 * Resolve the user theme directory per the XDG base-directory spec.
 */
export function userThemeDir({
  env = process.env,
  home = '',
}: {
  env?: Record<string, string | undefined>;
  home?: string;
} = {}): string {
  const xdg = env.XDG_CONFIG_HOME;
  const xdgOk = typeof xdg === 'string'
    && xdg.startsWith('/')
    && !xdg.includes('\0')
    && !xdg.includes('..');
  const configHome = xdgOk ? xdg.replace(/\/+$/, '') : `${home}/.config`;
  return `${configHome}/performance-mode-manager/themes`;
}
