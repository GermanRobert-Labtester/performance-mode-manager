// Screen-reader mode enter/leave helpers for the TUI host.
import { THEMES } from './themes.js';

export const ALT_SCREEN_ENTER = '\x1b[?1049h\x1b[H';
export const ALT_SCREEN_EXIT = '\x1b[?1049l';

type Host = {
  screenReaderMode: boolean;
  themeKey: string;
  visualThemeKey: string;
  liveRedraw: boolean;
  altScreenActive: boolean;
  setDensity(density: string): void;
  setTheme(key: string): void;
  applyLiveRedrawState(): void;
  canUseAltScreen(): boolean;
};

export type SetScreenReaderOpts = { manageScreen?: boolean };

function leaveAltScreen(host: Host, logWarn: (msg: string, detail?: unknown) => void): void {
  try {
    process.stdout.write(ALT_SCREEN_EXIT);
  } catch (error) {
    logWarn('Failed to leave alternate screen:', (error as Error)?.message || error);
  }
  host.altScreenActive = false;
}

function enterAltScreen(host: Host, logWarn: (msg: string, detail?: unknown) => void): void {
  try {
    process.stdout.write(ALT_SCREEN_ENTER);
    host.altScreenActive = true;
  } catch (error) {
    logWarn('Failed to enter alternate screen:', (error as Error)?.message || error);
    host.altScreenActive = false;
  }
}

export function applyScreenReaderMode(
  host: Host,
  enabled: boolean,
  { manageScreen = true }: SetScreenReaderOpts = {},
  logWarn: (msg: string, detail?: unknown) => void = () => {},
): void {
  const next = Boolean(enabled);
  if (next === host.screenReaderMode && host.themeKey === 'no-color') return;
  if (next && host.themeKey !== 'no-color') host.visualThemeKey = host.themeKey;
  host.screenReaderMode = next;

  if (next) {
    host.liveRedraw = false;
    host.setDensity('detailed');
    host.setTheme('no-color');
    host.applyLiveRedrawState();
    if (manageScreen && host.altScreenActive) leaveAltScreen(host, logWarn);
    return;
  }

  host.setTheme(THEMES[host.visualThemeKey] ? host.visualThemeKey : 'dark');
  if (manageScreen && !host.altScreenActive && host.canUseAltScreen()) {
    enterAltScreen(host, logWarn);
  }
}
