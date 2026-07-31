// Load user theme files from disk.

import {
  parseUserTheme,
  type UserThemePalette,
} from './theme-parse.js';

export const MAX_USER_THEMES = 32;
const MAX_FILE_BYTES = 64 * 1024;
const SAFE_KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;

interface DirectoryEntryLike {
  name: string;
  isFile(): boolean;
}

interface ThemeFsPromises {
  readdir(path: string, options: { withFileTypes: true }): Promise<DirectoryEntryLike[]>;
  stat(path: string): Promise<{ size: number }>;
  readFile(path: string, encoding: 'utf8'): Promise<string>;
}

async function readThemeText(
  fsPromises: ThemeFsPromises,
  filePath: string,
  entryName: string,
  logWarn: (message: string) => void,
): Promise<string | null> {
  try {
    const stats = await fsPromises.stat(filePath);
    if (stats.size > MAX_FILE_BYTES) {
      logWarn(`Skipping ${entryName}: ${stats.size} bytes exceeds the ${MAX_FILE_BYTES}-byte theme limit.`);
      return null;
    }
    return await fsPromises.readFile(filePath, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logWarn(`Skipping ${entryName}: ${detail}`);
    return null;
  }
}

function keyFromEntry(
  entryName: string,
  reserved: ReadonlySet<string>,
  logWarn: (message: string) => void,
): string | null {
  const key = entryName.slice(0, -'.json'.length).toLowerCase();
  if (!SAFE_KEY.test(key)) {
    logWarn(`Skipping ${entryName}: "${key}" is not a usable theme name (use lowercase letters, digits and dashes).`);
    return null;
  }
  if (reserved.has(key)) {
    logWarn(`Skipping ${entryName}: "${key}" is a built-in theme name and cannot be redefined.`);
    return null;
  }
  return key;
}

export async function loadUserThemes({
  fsPromises,
  directory,
  reservedKeys = [],
  logWarn = () => {},
}: {
  fsPromises: ThemeFsPromises;
  directory: string;
  reservedKeys?: readonly string[];
  logWarn?: (message: string) => void;
}): Promise<Record<string, UserThemePalette>> {
  let entries;
  try {
    entries = await fsPromises.readdir(directory, { withFileTypes: true });
  } catch {
    return {};
  }

  const reserved = new Set(reservedKeys);
  const candidates = entries
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (candidates.length > MAX_USER_THEMES) {
    logWarn(`Too many user themes in ${directory} (${candidates.length}); loading the first ${MAX_USER_THEMES} (limit).`);
  }

  const themes: Record<string, UserThemePalette> = {};
  for (const entry of candidates.slice(0, MAX_USER_THEMES)) {
    const key = keyFromEntry(entry.name, reserved, logWarn);
    if (!key) continue;
    const text = await readThemeText(fsPromises, `${directory}/${entry.name}`, entry.name, logWarn);
    if (text == null) continue;
    const { theme, error } = parseUserTheme(text, key);
    if (!theme) {
      logWarn(`Skipping ${entry.name}: ${error}`);
      continue;
    }
    themes[key] = theme.palette;
  }
  return themes;
}
