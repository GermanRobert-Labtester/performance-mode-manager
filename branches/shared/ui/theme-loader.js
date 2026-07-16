// Loads user-authored theme files from
// ~/.config/performance-mode-manager/themes/*.json.
//
// Everything here is written around one rule: these are files the app does
// not write. A user hand-edits them, copies them off a forum, or leaves a
// half-finished one behind. Not one of those cases may throw, hide the other
// themes, or stop startup — every failure is a skip with a warning naming
// the file, so the user can find out why their theme did not appear.
//
// The vocabulary is the TUI's SEMANTIC_KEYS (see tests/theme-loader.test.js,
// which pins the two together). That list has no background colours because
// a terminal owns its own background; the GUI does need them, so
// `bg-primary`/`bg-secondary` are accepted as optional extras rather than
// forcing a second file format.

// Required colours — exactly the TUI's semantic palette.
export const USER_THEME_KEYS = Object.freeze([
  'primary', 'secondary', 'accent', 'success',
  'warning', 'error', 'info', 'text', 'muted'
]);

// Optional, GUI-only: the TUI takes its background from the terminal.
export const USER_THEME_OPTIONAL_KEYS = Object.freeze(['bg-primary', 'bg-secondary']);

// Non-colour metadata a theme file may carry.
const META_KEYS = Object.freeze(['name', 'dark']);

// A theme file is a few hundred bytes. The cap is here so a mistake (a log
// renamed to .json) or a hostile file is rejected on its stat, not read.
const MAX_FILE_BYTES = 64 * 1024;

// A directory with hundreds of themes is a mistake or an attack, not a
// preference. Load a sane prefix and say so.
export const MAX_USER_THEMES = 32;

// Keys become `data-theme` attribute values and CSS selector fragments, so
// they are held to the same shape as the built-in keys.
const SAFE_KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// --- Distro accent ---------------------------------------------------------
//
// Only distros we have a real brand colour for. Guessing an accent for an
// unknown distro would be worse than the default, so unknown means no
// override rather than an approximation.
export const DISTRO_ACCENTS = Object.freeze({
  fedora: '#51A2DA',
  debian: '#A81D33'
});

/**
 * Parse the `KEY=value` lines of /etc/os-release.
 *
 * Written here rather than reused: monitor-service.js reads os-release with
 * a single inline `PRETTY_NAME` regex (monitor-service.js:569), not a
 * parser, and it does not expose `ID` or `ID_LIKE` at all. This is the first
 * caller that needs the actual fields.
 *
 * @param {unknown} text
 * @returns {Record<string, string>} empty for unusable input; never throws.
 */
export function parseOsRelease(text) {
  if (typeof text !== 'string' || text === '') return {};

  const fields = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    // os-release quotes values inconsistently; both forms are legal.
    fields[key] = line.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
  }
  return fields;
}

/**
 * The brand accent for the running distro, if we know one.
 *
 * @param {unknown} osReleaseText - contents of /etc/os-release
 * @returns {string | null} a #rrggbb accent, or null to leave the theme alone
 */
export function distroAccent(osReleaseText) {
  const { ID, ID_LIKE } = parseOsRelease(osReleaseText);

  // An exact ID is a better signal than a family hint, so it wins.
  if (ID && DISTRO_ACCENTS[ID.toLowerCase()]) return DISTRO_ACCENTS[ID.toLowerCase()];

  // ID_LIKE is a space-separated list of families, most-specific first.
  for (const like of String(ID_LIKE ?? '').toLowerCase().split(/\s+/).filter(Boolean)) {
    if (DISTRO_ACCENTS[like]) return DISTRO_ACCENTS[like];
  }
  return null;
}

/**
 * Decide whether to apply the distro accent at startup.
 *
 * The policy, not the colour, is the point: a branded default the user
 * cannot escape is worse than no branding. So this is a *first-run* nicety
 * only — the moment there is a saved config, or the user has picked a theme,
 * the answer is always null.
 *
 * @param {{ osRelease?: unknown, hasSavedConfig?: boolean, themeChosenByUser?: boolean }} options
 * @returns {string | null}
 */
export function resolveStartupAccent({ osRelease, hasSavedConfig = false, themeChosenByUser = false } = {}) {
  if (hasSavedConfig || themeChosenByUser) return null;
  return distroAccent(osRelease);
}

/**
 * Resolve the user theme directory per the XDG base-directory spec.
 * @param {{ env?: Record<string, string|undefined>, home?: string }} [options]
 * @returns {string}
 */
export function userThemeDir({ env = process.env, home = '' } = {}) {
  const configHome = typeof env.XDG_CONFIG_HOME === 'string'
    && env.XDG_CONFIG_HOME.startsWith('/')
    && !env.XDG_CONFIG_HOME.includes('\0')
    && !env.XDG_CONFIG_HOME.includes('..')
    ? env.XDG_CONFIG_HOME.replace(/\/+$/, '')
    : `${home}/.config`;
  return `${configHome}/performance-mode-manager/themes`;
}

/**
 * Validate one theme file body.
 *
 * @param {string} text - raw file contents
 * @param {string} key - theme key, derived from the filename
 * @returns {{ theme: { key: string, palette: object } | null, error: string | null }}
 *   Never throws. `error` always explains *which* key was wrong, because
 *   "your theme is invalid" is not a message anyone can act on.
 */
export function parseUserTheme(text, key) {
  let body;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return { theme: null, error: `not valid JSON (${error.message})` };
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { theme: null, error: 'expected a JSON object' };
  }

  // Reject unknown keys rather than ignoring them: a typo like "backgroud"
  // should be reported, not silently dropped to leave the user staring at a
  // theme that renders wrong. This also catches "__proto__" and
  // "constructor" as a side effect of being an allowlist.
  const allowed = new Set([...USER_THEME_KEYS, ...USER_THEME_OPTIONAL_KEYS, ...META_KEYS]);
  const unknown = Object.keys(body).filter(candidate => !allowed.has(candidate));
  if (unknown.length > 0) {
    return { theme: null, error: `unknown key(s): ${unknown.join(', ')}` };
  }

  if (typeof body.dark !== 'boolean') {
    return { theme: null, error: 'the "dark" key must be true or false' };
  }
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.length > 64)) {
    return { theme: null, error: 'the "name" key must be a string of at most 64 characters' };
  }

  // Built fresh, and only from keys we asked for, so nothing from the file's
  // prototype or an unexpected key can ride along.
  const palette = { name: typeof body.name === 'string' && body.name !== '' ? body.name : key, dark: body.dark };

  for (const colorKey of USER_THEME_KEYS) {
    const value = body[colorKey];
    if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
      return { theme: null, error: `"${colorKey}" must be a #rrggbb colour (got ${JSON.stringify(value)})` };
    }
    palette[colorKey] = value.toLowerCase();
  }

  for (const colorKey of USER_THEME_OPTIONAL_KEYS) {
    const value = body[colorKey];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
      return { theme: null, error: `"${colorKey}" must be a #rrggbb colour (got ${JSON.stringify(value)})` };
    }
    palette[colorKey] = value.toLowerCase();
  }

  return { theme: { key, palette }, error: null };
}

/**
 * Load and validate every theme file in a directory.
 *
 * @param {object} options
 * @param {object} options.fsPromises
 * @param {string} options.directory
 * @param {string[]} [options.reservedKeys] - built-in theme keys a user file may not shadow
 * @param {(...args: unknown[]) => void} [options.logWarn]
 * @returns {Promise<Record<string, object>>} key -> palette. Empty when there
 *   are no user themes, which is the normal case.
 */
export async function loadUserThemes({ fsPromises, directory, reservedKeys = [], logWarn = () => {} }) {
  let entries;
  try {
    entries = await fsPromises.readdir(directory, { withFileTypes: true });
  } catch {
    // No themes directory is the overwhelmingly common case, not a fault.
    return {};
  }

  const reserved = new Set(reservedKeys);
  const candidates = entries
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (candidates.length > MAX_USER_THEMES) {
    logWarn(`Too many user themes in ${directory} (${candidates.length}); loading the first ${MAX_USER_THEMES} (limit).`);
  }

  const themes = {};
  for (const entry of candidates.slice(0, MAX_USER_THEMES)) {
    const filePath = `${directory}/${entry.name}`;
    const key = entry.name.slice(0, -'.json'.length).toLowerCase();

    if (!SAFE_KEY.test(key)) {
      logWarn(`Skipping ${entry.name}: "${key}" is not a usable theme name (use lowercase letters, digits and dashes).`);
      continue;
    }
    if (reserved.has(key)) {
      logWarn(`Skipping ${entry.name}: "${key}" is a built-in theme name and cannot be redefined.`);
      continue;
    }

    let text;
    try {
      const stats = await fsPromises.stat(filePath);
      if (stats.size > MAX_FILE_BYTES) {
        logWarn(`Skipping ${entry.name}: ${stats.size} bytes exceeds the ${MAX_FILE_BYTES}-byte theme limit.`);
        continue;
      }
      text = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      logWarn(`Skipping ${entry.name}: ${error.message}`);
      continue;
    }

    const { theme, error } = parseUserTheme(text, key);
    if (!theme) {
      logWarn(`Skipping ${entry.name}: ${error}`);
      continue;
    }
    themes[key] = theme.palette;
  }

  return themes;
}
