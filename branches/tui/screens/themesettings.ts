// TUI theme gallery.
//
// The gallery is a raw-mode, arrow-key picker with a live preview. Screen-reader
// mode and non-TTY stdin fall back to the linear numbered list.
import { THEMES, ProgressBar, type TuiTheme } from '../themes.js';
import type { KeySessionHost } from '../raw-session.js';
import {
  type GalleryRow,
  PREVIEW_WIDTH,
  buildListLines,
  printGalleryLayout,
  themeGalleryGroups,
  TERMINAL_THEME_KEYS,
} from './themesettings-gallery.js';
import { runThemeGallery, runThemeList } from './themesettings-session.js';

export { themeGalleryGroups, TERMINAL_THEME_KEYS };

/** The mixin's own surface, importable by the host and by tests. */
export interface ThemeSettingsMixin {
  themePreviewLines(key: string): string[];
  drawThemeGallery(rows: readonly GalleryRow[], selectedRow: number, savedKey: string): void;
  showThemeGallery(): Promise<void>;
  showThemeList(): Promise<void>;
  showThemeSettings(): Promise<void>;
}

/** What the mixin needs from PerformanceModeTUI (duck-typed host). */
export interface ThemeSettingsHost extends KeySessionHost, ThemeSettingsMixin {
  theme: TuiTheme;
  themeKey: string;
  running: boolean;
  screenReaderMode?: boolean;
  clear(): void;
  printHeader(): void;
  setTheme(key: string): void;
  saveConfig(): Promise<void>;
  showSuccess(message: string): void;
  ask(prompt: string): Promise<string>;
}

export const showThemeSettingsMixin: ThemeSettingsMixin & ThisType<ThemeSettingsHost> = {
  themePreviewLines(key: string) {
    const theme = THEMES[key];
    const { bold, dim, reset, success, warning, error, accent, primary, info, muted } = theme;
    const bar = new ProgressBar(14, theme);
    return [
      `${bold}Preview — ${theme.name}${reset}`,
      `${dim}${'─'.repeat(PREVIEW_WIDTH - 4)}${reset}`,
      `${bold}CPU${reset}  ${bar.render(62, 100, '')}`,
      `${bold}RAM${reset}  ${bar.render(28, 100, '')}`,
      '',
      `${success}✓ healthy${reset}  ${warning}⚠ warning${reset}  ${error}✗ critical${reset}`,
      `${success}●${reset} ${bold}Active Profile:${reset} ${accent}BALANCED${reset}`,
      `${primary}primary${reset} · ${accent}accent${reset} · ${info}info${reset} · ${muted}muted${reset}`,
      '',
      `${dim}color mode: ${theme.mode}${reset}`
    ];
  },

  drawThemeGallery(rows: readonly GalleryRow[], selectedRow: number, savedKey: string) {
    const { bold, dim, reset } = this.theme;
    this.clear();
    this.printHeader();
    console.log(`${bold}🎨 Theme Gallery${reset}  ${dim}— the screen previews the highlighted theme live${reset}\n`);
    const { listLines, selectedKey } = buildListLines(rows, selectedRow, savedKey, this.theme);
    const preview = this.themePreviewLines(
      selectedKey === savedKey && rows[selectedRow]?.type !== 'theme' ? this.themeKey : selectedKey,
    );
    printGalleryLayout(listLines, preview, dim, reset);
  },

  async showThemeGallery() {
    await runThemeGallery(this);
  },

  async showThemeList() {
    await runThemeList(this);
  },

  async showThemeSettings() {
    if (this.screenReaderMode || !process.stdin.isTTY) {
      return this.showThemeList();
    }
    return this.showThemeGallery();
  }
};
