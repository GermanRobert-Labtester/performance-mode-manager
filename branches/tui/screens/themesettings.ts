// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI theme gallery.
//
// The gallery is a raw-mode, arrow-key picker with a live preview: moving the
// cursor repaints the whole screen in the candidate theme, and a preview card
// renders the app's own primitives (progress bars, severity glyphs, profile
// line) in that palette — you see exactly what you're choosing, not a swatch
// abstraction. Enter keeps the theme, Esc reverts to the one you came in with.
//
// Screen-reader mode and non-TTY stdin fall back to the linear numbered list:
// a live-repaint gallery is exactly the wrong interface for a screen reader.
import { THEMES, THEME_KEYS, allThemeKeys, ProgressBar } from '../themes.js';
import { padTo, joinHorizontal } from '../monitor-render.js';
import { runKeySession } from '../raw-session.js';

// Terminal-native and accessibility palettes group separately from the
// dark/light split so they read as the deliberate modes they are.
export const TERMINAL_THEME_KEYS = new Set([
  'matrix', 'amber', 'mono', 'high-contrast', 'color-blind-safe', 'no-color'
]);

export function themeGalleryGroups(keys = THEME_KEYS, themes = THEMES) {
  const groups = [
    { label: 'DARK', keys: [] },
    { label: 'LIGHT', keys: [] },
    { label: 'TERMINAL & ACCESSIBILITY', keys: [] }
  ];
  for (const key of keys) {
    if (TERMINAL_THEME_KEYS.has(key)) groups[2].keys.push(key);
    else if (themes[key]?.dark) groups[0].keys.push(key);
    else groups[1].keys.push(key);
  }
  return groups.filter(group => group.keys.length > 0);
}

// Flatten groups into render rows; selection moves over theme rows only.
function galleryRows(groups) {
  const rows = [];
  for (const group of groups) {
    rows.push({ type: 'header', label: group.label });
    for (const key of group.keys) rows.push({ type: 'theme', key });
  }
  return rows;
}

function swatchFor(theme) {
  const { reset } = theme;
  return `${theme.primary}██${theme.success}██${theme.warning}██${theme.error}██${theme.info}██${reset}`;
}

const PREVIEW_WIDTH = 36;

export const showThemeSettingsMixin = {
  // The preview card uses the same primitives the real screens use, so what
  // the gallery shows is what every other screen will look like.
  themePreviewLines(key) {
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

  drawThemeGallery(rows, selectedRow, savedKey) {
    const { bold, dim, reset, primary, success } = this.theme;
    this.clear();
    this.printHeader();
    console.log(`${bold}🎨 Theme Gallery${reset}  ${dim}— the screen previews the highlighted theme live${reset}\n`);

    const terminalRows = process.stdout.rows || 24;
    const chromeRows = 12; // header box + title + hints + margins
    const visibleCount = Math.max(6, terminalRows - chromeRows);

    // Keep the selection inside the window.
    let start = 0;
    if (rows.length > visibleCount) {
      start = Math.min(
        Math.max(0, selectedRow - Math.floor(visibleCount / 2)),
        rows.length - visibleCount
      );
    }
    const visible = rows.slice(start, start + visibleCount);

    const listLines = visible.map((row, i) => {
      if (row.type === 'header') {
        return `  ${dim}${row.label}${reset}`;
      }
      const theme = THEMES[row.key];
      const index = start + i;
      const isSelected = index === selectedRow;
      const isSaved = row.key === savedKey;
      const marker = isSelected ? `${primary}${bold}▸${reset}` : ' ';
      const check = isSaved ? `${success}✓${reset}` : ' ';
      const name = isSelected
        ? `${bold}${padTo(theme.name, 22)}${reset}`
        : padTo(theme.name, 22);
      return ` ${marker}${check} ${name} ${swatchFor(theme)}`;
    });

    const above = start;
    const below = rows.length - (start + visible.length);
    if (above > 0) listLines.unshift(`  ${dim}↑ ${above} more${reset}`);
    else listLines.unshift('');
    if (below > 0) listLines.push(`  ${dim}↓ ${below} more${reset}`);
    else listLines.push('');

    const selectedKey = rows[selectedRow]?.key ?? this.themeKey;
    const preview = this.themePreviewLines(selectedKey);

    const columns = process.stdout.columns || 80;
    if (columns >= 44 + PREVIEW_WIDTH + 4) {
      const listWidth = 44;
      joinHorizontal(
        [listLines.map(line => padTo(line, listWidth)), preview],
        3
      ).forEach(line => console.log(line));
    } else {
      listLines.forEach(line => console.log(line));
      console.log('');
      preview.forEach(line => console.log(`  ${line}`));
    }

    console.log(`\n${dim}[↑/↓ or j/k] move · [PgUp/PgDn] jump · [Enter] keep theme · [Esc/q] revert${reset}`);
  },

  async showThemeGallery() {
    const originalKey = this.themeKey;
    // allThemeKeys() rather than THEME_KEYS: user themes are pickable too,
    // and sort into the dark/light groups by their own `dark` flag.
    const groups = themeGalleryGroups(allThemeKeys());
    const rows = galleryRows(groups);
    const themeRowIndexes = rows
      .map((row, index) => (row.type === 'theme' ? index : null))
      .filter(index => index !== null);

    let selectedRow = rows.findIndex(row => row.type === 'theme' && row.key === originalKey);
    if (selectedRow < 0) selectedRow = themeRowIndexes[0];

    const moveSelection = (step) => {
      const position = themeRowIndexes.indexOf(selectedRow);
      const next = Math.min(themeRowIndexes.length - 1, Math.max(0, position + step));
      selectedRow = themeRowIndexes[next];
      // Live preview: repaint everything in the candidate palette.
      this.setTheme(rows[selectedRow].key);
      this.drawThemeGallery(rows, selectedRow, originalKey);
    };

    let confirmed = false;
    this.drawThemeGallery(rows, selectedRow, originalKey);

    await runKeySession(this, async (key) => {
      const str = key.str ?? '';
      const name = key.name;
      if (name === 'up' || str === 'k') moveSelection(-1);
      else if (name === 'down' || str === 'j') moveSelection(1);
      else if (name === 'pageup') moveSelection(-5);
      else if (name === 'pagedown') moveSelection(5);
      else if (name === 'return') {
        confirmed = true;
        return false;
      } else if (name === 'escape' || str === 'q' || name === 'ctrl-c') {
        return false;
      }
      return true;
    });

    if (confirmed) {
      this.setTheme(rows[selectedRow].key);
      await this.saveConfig();
      this.showSuccess(`Theme set to ${this.theme.name} (saved)`);
      await this.delay(700);
    } else {
      this.setTheme(originalKey);
    }
  },

  // Linear picker: used directly in screen-reader mode and on non-TTY stdin,
  // where single-keypress navigation and live repainting would be hostile.
  async showThemeList() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success } = this.theme;

      console.log(`${bold}🎨 Theme Selection${reset}`);
      console.log(`${dim}Color mode: ${this.theme.mode}${reset}\n`);

      let optionNumber = 0;
      const numbered = [];
      for (const group of themeGalleryGroups()) {
        console.log(`${dim}${group.label}${reset}`);
        for (const key of group.keys) {
          const theme = THEMES[key];
          optionNumber += 1;
          numbered.push(key);
          const marker = key === this.themeKey ? `${success}✓${reset}` : ' ';
          console.log(
            `${marker} ${String(optionNumber).padStart(2)}. ${swatchFor(theme)}  ` +
            `${theme.primary}${theme.name}${reset}`
          );
        }
      }

      console.log(`\n${dim}Enter a number to apply, or press Enter to go back.${reset}`);
      const answer = await this.ask(`${this.theme.primary}Theme: ${reset}`);
      if (!this.running || answer === '') return;

      const index = /^\d+$/.test(answer) ? parseInt(answer, 10) - 1 : -1;
      if (index >= 0 && index < numbered.length) {
        this.setTheme(numbered[index]);
        await this.saveConfig();
        console.log(`${this.theme.success}✓ Theme set to ${this.theme.name} (saved)${this.theme.reset}`);
        await this.delay(700);
      } else {
        console.log(`${this.theme.error}Invalid theme number.${this.theme.reset}`);
        await this.delay(800);
      }
    }
  },

  async showThemeSettings() {
    if (this.screenReaderMode || !process.stdin.isTTY) {
      return this.showThemeList();
    }
    return this.showThemeGallery();
  }
};
