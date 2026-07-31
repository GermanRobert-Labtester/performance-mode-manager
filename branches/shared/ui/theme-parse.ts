// Theme file parsing helpers.

export const USER_THEME_KEYS = Object.freeze([
  'primary', 'secondary', 'accent', 'success',
  'warning', 'error', 'info', 'text', 'muted',
] as const);

export type UserThemeColorKey = (typeof USER_THEME_KEYS)[number];

export const USER_THEME_OPTIONAL_KEYS = Object.freeze(['bg-primary', 'bg-secondary'] as const);
export type UserThemeOptionalColorKey = (typeof USER_THEME_OPTIONAL_KEYS)[number];

export interface UserThemePalette extends Record<UserThemeColorKey, string> {
  name: string;
  dark: boolean;
  'bg-primary'?: string;
  'bg-secondary'?: string;
}

export interface ParsedUserTheme {
  key: string;
  palette: UserThemePalette;
}

export type ParseUserThemeResult =
  | { theme: ParsedUserTheme; error: null }
  | { theme: null; error: string };

const META_KEYS = Object.freeze(['name', 'dark']);
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateThemeShape(body: Record<string, unknown>): string | null {
  const allowed = new Set([...USER_THEME_KEYS, ...USER_THEME_OPTIONAL_KEYS, ...META_KEYS]);
  const unknown = Object.keys(body).filter(candidate => !allowed.has(candidate));
  if (unknown.length > 0) return `unknown key(s): ${unknown.join(', ')}`;
  if (typeof body.dark !== 'boolean') return 'the "dark" key must be true or false';
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.length > 64)) {
    return 'the "name" key must be a string of at most 64 characters';
  }
  return null;
}

function parseRequiredColors(body: Record<string, unknown>): string | null {
  for (const colorKey of USER_THEME_KEYS) {
    const value = body[colorKey];
    if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
      return `"${colorKey}" must be a #rrggbb colour (got ${JSON.stringify(value)})`;
    }
  }
  return null;
}

function parseOptionalColors(
  body: Record<string, unknown>,
): { colors?: Partial<Record<UserThemeOptionalColorKey, string>>; error?: string } {
  const optionalColors: Partial<Record<UserThemeOptionalColorKey, string>> = {};
  for (const colorKey of USER_THEME_OPTIONAL_KEYS) {
    const value = body[colorKey];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
      return { error: `"${colorKey}" must be a #rrggbb colour (got ${JSON.stringify(value)})` };
    }
    optionalColors[colorKey] = value.toLowerCase();
  }
  return { colors: optionalColors };
}

function buildPalette(
  body: Record<string, unknown>,
  key: string,
  optionalColors: Partial<Record<UserThemeOptionalColorKey, string>> | undefined,
): UserThemePalette {
  const name = typeof body.name === 'string' && body.name !== '' ? body.name : key;
  const color = (colorKey: UserThemeColorKey): string => {
    const value = body[colorKey];
    return typeof value === 'string' ? value.toLowerCase() : '';
  };
  return {
    name,
    dark: body.dark as boolean,
    primary: color('primary'),
    secondary: color('secondary'),
    accent: color('accent'),
    success: color('success'),
    warning: color('warning'),
    error: color('error'),
    info: color('info'),
    text: color('text'),
    muted: color('muted'),
    ...optionalColors,
  };
}

function parseThemeBody(body: Record<string, unknown>, key: string): ParseUserThemeResult {
  const shapeError = validateThemeShape(body);
  if (shapeError) return { theme: null, error: shapeError };

  const colorError = parseRequiredColors(body);
  if (colorError) return { theme: null, error: colorError };

  const optional = parseOptionalColors(body);
  if (optional.error) return { theme: null, error: optional.error };

  return {
    theme: { key, palette: buildPalette(body, key, optional.colors) },
    error: null,
  };
}

export function parseUserTheme(text: string, key: string): ParseUserThemeResult {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { theme: null, error: `not valid JSON (${detail})` };
  }
  if (!isRecord(body)) return { theme: null, error: 'expected a JSON object' };
  return parseThemeBody(body, key);
}
