// Parses a KDE `kdeglobals` file into the small set of semantic color tokens
// the theme system needs.
//
// kdeglobals is a plain INI file with one quirk that trips up a naive
// parser: colors are stored as "r,g,b" decimal triples, not hex, and section
// names contain colons ("[Colors:View]"). A user who hand-edits their
// palette (custom accent, tweaked background) keeps whatever stock
// "BreezeDark"/"BreezeLight" scheme name KDE originally wrote, so that name
// is never trusted — dark/light is derived from the actual luminance of
// BackgroundNormal instead.
//
// `text` is untrusted external input (a desktop config file this app did not
// write): a corrupt, foreign, or hand-mangled body must never throw or crash
// the app. Every failure path below returns null instead.
//
// Pure — no I/O, no DOM. The caller reads the file and hands us its contents.

const SECTION_RE = /^\[(.+)\]$/;

// AccentColor lives in [General], not [Colors:View], and represents an
// explicit user choice, so it wins over DecorationFocus when both exist.
const GENERAL_ACCENT_KEY = 'AccentColor';
const VIEW_ACCENT_KEY = 'DecorationFocus';

// Keys in [Colors:View] that map straight onto a token when present. These
// are optional: a scheme missing one just omits that token rather than
// failing the whole parse.
const OPTIONAL_KEY_TO_TOKEN = Object.freeze({
  ForegroundNormal: 'text',
  BackgroundAlternate: 'bg-secondary'
});

// ITU-R BT.601 perceived-brightness weights; below this on a 0-255 scale
// counts as a dark background.
const DARK_LUMINANCE_THRESHOLD = 128;

export interface KdeTheme {
  dark: boolean;
  tokens: Record<string, string>;
}

/**
 * Split an INI-style body into `{ sectionName: { key: rawValue } }`.
 * Comments (`#` or `;`) and blank lines are skipped. A key=value line seen
 * before any `[Section]` header is skipped rather than attributed anywhere.
 *
 * @param {string} text
 * @returns {Record<string, Record<string, string>>}
 */
function applySectionLine(
  line: string,
  sections: Record<string, Record<string, string>>,
  current: string | null,
): string | null {
  const sectionMatch = SECTION_RE.exec(line);
  if (sectionMatch) {
    const name = sectionMatch[1] ?? null;
    if (name !== null && !sections[name]) sections[name] = {};
    return name;
  }
  if (current === null) return current;
  const separatorIndex = line.indexOf('=');
  if (separatorIndex === -1) return current;
  const key = line.slice(0, separatorIndex).trim();
  if (key === '') return current;
  const section = sections[current];
  if (section) section[key] = line.slice(separatorIndex + 1).trim();
  return current;
}

function parseSections(text: string): Record<string, Record<string, string>> {
  const sections: Record<string, Record<string, string>> = {};
  let current: string | null = null;

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    current = applySectionLine(line, sections, current);
  }

  return sections;
}

/**
 * Parse a KDE "r,g,b" decimal triple into a lowercase "#rrggbb" hex string.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function parseRgbTriple(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const parts = value.split(',');
  if (parts.length !== 3) return null;

  const channels = parts.map(part => Number(part.trim()));
  const isValidChannel = (channel: number): boolean =>
    Number.isInteger(channel) && channel >= 0 && channel <= 255;
  if (!channels.every(isValidChannel)) return null;

  return '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('');
}

/**
 * Perceived luminance of a "#rrggbb" hex string, 0 (black) to 255 (white).
 * @param {string} hex
 * @returns {number}
 */
function luminanceOf(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Parse a KDE `kdeglobals` file body into semantic color tokens.
 *
 * @param {string} text - raw contents of a kdeglobals file
 * @returns {{ dark: boolean, tokens: Record<string, string> } | null}
 *   `null` when the input cannot be parsed into a usable palette — no
 *   `[Colors:View]` section, no (valid) `BackgroundNormal`, empty input, or
 *   any other unrecognisable body. This never throws.
 */
export function parseKdeGlobals(text: unknown): KdeTheme | null {
  if (typeof text !== 'string' || text.trim() === '') return null;

  const sections = parseSections(text.replace(/\r\n/g, '\n'));
  const colorsView = sections['Colors:View'];
  if (!colorsView) return null;

  // BackgroundNormal is the one value we cannot do without: it is both the
  // bg-primary token and the sole source of the dark/light determination.
  const bgPrimary = parseRgbTriple(colorsView.BackgroundNormal);
  if (!bgPrimary) return null;

  const tokens: Record<string, string> = { 'bg-primary': bgPrimary };

  for (const [key, token] of Object.entries(OPTIONAL_KEY_TO_TOKEN)) {
    const parsed = parseRgbTriple(colorsView[key]);
    if (parsed) tokens[token] = parsed;
  }

  const general = sections.General || {};
  const primary = parseRgbTriple(general[GENERAL_ACCENT_KEY]) || parseRgbTriple(colorsView[VIEW_ACCENT_KEY]);
  if (primary) tokens.primary = primary;

  return {
    dark: luminanceOf(bgPrimary) < DARK_LUMINANCE_THRESHOLD,
    tokens
  };
}
