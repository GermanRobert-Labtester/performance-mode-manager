// Gallery draw + list helpers for theme settings.
import { THEMES, THEME_KEYS, type TuiTheme } from '../themes.js';
import { padTo, joinHorizontal } from '../monitor-render.js';

export type GalleryRow =
  | { type: 'header'; label: string }
  | { type: 'theme'; key: string };

export const PREVIEW_WIDTH = 36;

export const TERMINAL_THEME_KEYS = new Set([
  'matrix', 'amber', 'mono', 'high-contrast', 'color-blind-safe', 'no-color',
]);

export type ThemeGalleryGroup = {
  label: string;
  keys: string[];
};

export function themeGalleryGroups(
  keys: readonly string[] = THEME_KEYS,
  themes: Readonly<Record<string, TuiTheme>> = THEMES,
): ThemeGalleryGroup[] {
  const groups: ThemeGalleryGroup[] = [
    { label: 'DARK', keys: [] },
    { label: 'LIGHT', keys: [] },
    { label: 'TERMINAL & ACCESSIBILITY', keys: [] },
  ];
  for (const key of keys) {
    if (TERMINAL_THEME_KEYS.has(key)) groups[2].keys.push(key);
    else if (themes[key]?.dark) groups[0].keys.push(key);
    else groups[1].keys.push(key);
  }
  return groups.filter(group => group.keys.length > 0);
}

export function galleryRows(groups: readonly ThemeGalleryGroup[]): GalleryRow[] {
  const rows: GalleryRow[] = [];
  for (const group of groups) {
    rows.push({ type: 'header', label: group.label });
    for (const key of group.keys) rows.push({ type: 'theme', key });
  }
  return rows;
}

export function swatchFor(theme: TuiTheme): string {
  const { reset } = theme;
  return `${theme.primary}██${theme.success}██${theme.warning}██${theme.error}██${theme.info}██${reset}`;
}

export function buildListLines(
  rows: readonly GalleryRow[],
  selectedRow: number,
  savedKey: string,
  theme: TuiTheme,
): { listLines: string[]; selectedKey: string } {
  const { bold, dim, reset, primary, success } = theme;
  const terminalRows = process.stdout.rows || 24;
  const chromeRows = 12;
  const visibleCount = Math.max(6, terminalRows - chromeRows);

  let start = 0;
  if (rows.length > visibleCount) {
    start = Math.min(
      Math.max(0, selectedRow - Math.floor(visibleCount / 2)),
      rows.length - visibleCount,
    );
  }
  const visible = rows.slice(start, start + visibleCount);

  const listLines: string[] = visible.map((row, i) => {
    if (row.type === 'header') return `  ${dim}${row.label}${reset}`;
    const t = THEMES[row.key];
    const index = start + i;
    const isSelected = index === selectedRow;
    const isSaved = row.key === savedKey;
    const marker = isSelected ? `${primary}${bold}▸${reset}` : ' ';
    const check = isSaved ? `${success}✓${reset}` : ' ';
    const name = isSelected ? `${bold}${padTo(t.name, 22)}${reset}` : padTo(t.name, 22);
    return ` ${marker}${check} ${name} ${swatchFor(t)}`;
  });

  const above = start;
  const below = rows.length - (start + visible.length);
  if (above > 0) listLines.unshift(`  ${dim}↑ ${above} more${reset}`);
  else listLines.unshift('');
  if (below > 0) listLines.push(`  ${dim}↓ ${below} more${reset}`);
  else listLines.push('');

  const selectedEntry = rows[selectedRow];
  const selectedKey = selectedEntry?.type === 'theme' ? selectedEntry.key : savedKey;
  return { listLines, selectedKey };
}

export function printGalleryLayout(listLines: string[], preview: string[], dim: string, reset: string): void {
  const columns = process.stdout.columns || 80;
  if (columns >= 44 + PREVIEW_WIDTH + 4) {
    const listWidth = 44;
    joinHorizontal(
      [listLines.map(line => padTo(line, listWidth)), preview],
      3,
    ).forEach(line => console.log(line));
  } else {
    listLines.forEach(line => console.log(line));
    console.log('');
    preview.forEach(line => console.log(`  ${line}`));
  }
  console.log(`\n${dim}[↑/↓ or j/k] move · [PgUp/PgDn] jump · [Enter] keep theme · [Esc/q] revert${reset}`);
}
