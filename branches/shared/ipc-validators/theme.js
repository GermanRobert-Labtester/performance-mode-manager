// Validator for the KDE theme payload.
//
// Unusual among the validators here in that it guards a *main → renderer*
// push rather than renderer input. It earns its place: these tokens come
// from a file the app does not write (~/.config/kdeglobals) and end up
// interpolated into inline CSS custom properties on <body>. That is a
// string-to-CSS boundary, so the payload is treated as untrusted right up to
// the point of use.
//
// kde-colors.js already emits only "#rrggbb", so in practice nothing should
// ever be dropped here. That is the point — this is the check that keeps it
// true if the parser is ever loosened.

// The semantic tokens a KDE scheme is allowed to drive. Anything else in the
// payload is dropped rather than passed through, so a future kdeglobals key
// cannot quietly become a CSS property this app never intended to set.
export const KDE_TOKEN_KEYS = Object.freeze(['bg-primary', 'bg-secondary', 'text', 'primary']);

// Deliberately strict: a literal six-digit hex colour and nothing else. No
// var(), no url(), no shorthand, no trailing ";color:red".
const HEX_COLOR = /^#[0-9a-f]{6}$/;

/**
 * @param {unknown} value
 * @returns {{ dark: boolean, tokens: Record<string, string> } | null}
 *   `null` when the payload is unusable — including when it carries no
 *   background colour, which is the one token the theme cannot render without.
 */
export function asKdeTheme(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.dark !== 'boolean') return null;

  const tokens = value.tokens;
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return null;

  // Pulling only known keys off the input (rather than iterating its own
  // properties) is what makes a "__proto__" entry a non-event.
  const safeTokens = {};
  for (const key of KDE_TOKEN_KEYS) {
    const token = tokens[key];
    if (typeof token === 'string' && HEX_COLOR.test(token)) safeTokens[key] = token;
  }

  if (!safeTokens['bg-primary']) return null;
  return { dark: value.dark, tokens: safeTokens };
}

// --- User themes -----------------------------------------------------------

// The colours a user theme file may drive in the GUI. Same reasoning as
// above: these reach a style attribute, so they are re-checked at the
// boundary even though theme-loader.js has already validated the file.
const USER_THEME_TOKENS = Object.freeze([
  'primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info',
  'text', 'muted', 'bg-primary', 'bg-secondary'
]);

const SAFE_THEME_KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * Validate the user-theme roster crossing from main to the renderer.
 *
 * @param {unknown} value - `{ [key]: palette }`
 * @returns {Record<string, object>} only the entries that survive. Never
 *   null: no user themes is a perfectly ordinary answer, and one bad entry
 *   must not cost the user the rest.
 */
export function asUserThemes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const safe = {};
  for (const [key, palette] of Object.entries(value)) {
    // The key becomes a data-theme value and a DOM id fragment.
    if (!SAFE_THEME_KEY.test(key)) continue;
    if (!palette || typeof palette !== 'object' || Array.isArray(palette)) continue;
    if (typeof palette.dark !== 'boolean') continue;

    const tokens = {};
    for (const token of USER_THEME_TOKENS) {
      const colour = palette[token];
      if (typeof colour === 'string' && HEX_COLOR.test(colour)) tokens[token] = colour;
    }
    if (Object.keys(tokens).length === 0) continue;

    safe[key] = {
      name: typeof palette.name === 'string' && palette.name.length > 0 && palette.name.length <= 64
        ? palette.name
        : key,
      dark: palette.dark,
      tokens
    };
  }
  return safe;
}
