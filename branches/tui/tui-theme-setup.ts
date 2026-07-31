// Theme / accent / background startup helpers.
import fs from 'fs/promises';
import { THEMES, THEME_KEYS, registerUserThemes, withAccent } from './themes.js';
import { queryTerminalBackground } from './detect-background.js';
import { loadUserThemes, resolveStartupAccent } from '../shared/ui/theme-loader.js';
import { warn as logWarn } from '../shared/log.js';
import { USER_THEMES_DIR } from './tui-constants.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export async function loadUserThemeFiles(host: Host): Promise<void> {
  const palettes = await loadUserThemes({
    fsPromises: fs,
    directory: USER_THEMES_DIR,
    reservedKeys: THEME_KEYS,
    logWarn: message => host.keybindingWarnings.push(message),
  });
  registerUserThemes(palettes);
}

export async function applyDistroAccent(host: Host): Promise<void> {
  if (host.themeChosenByUser) return;
  let osRelease: string | null = null;
  try {
    osRelease = await fs.readFile('/etc/os-release', 'utf8');
  } catch {
    return;
  }
  const accent = resolveStartupAccent({
    osRelease,
    hasSavedConfig: host.hasSavedConfig,
    themeChosenByUser: host.themeChosenByUser,
  });
  if (!accent) return;
  host.accent = accent;
  host.setTheme(host.themeKey);
}

export async function applyDetectedBackground(host: Host): Promise<void> {
  if (host.themeChosenByUser) return;
  const result = await queryTerminalBackground({
    logNotice: message => logWarn('[theme]', message),
  });
  host.detectedBackground = result;
  if (result.source !== 'osc11' || result.dark) return;
  host.setTheme('light');
  host.visualThemeKey = 'light';
}

export function setTheme(host: Host, key: string): boolean {
  if (!THEMES[key]) return false;
  if (host.screenReaderMode && key !== 'no-color') {
    host.visualThemeKey = key;
    return true;
  }
  host.themeKey = key;
  host.theme = (host.accent ? withAccent(key, host.accent) : null) ?? THEMES[key];
  host.progressBar.setTheme(host.theme);
  if (key !== 'no-color') host.visualThemeKey = key;
  return true;
}
