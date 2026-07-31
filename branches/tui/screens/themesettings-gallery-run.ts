// Interactive theme gallery key-session runner.
import { allThemeKeys } from '../themes.js';
import { runKeySession } from '../raw-session.js';
import { themeGalleryGroups, galleryRows } from './themesettings-gallery.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

type GalleryState = {
  rows: ReturnType<typeof galleryRows>;
  themeRowIndexes: number[];
  selectedRow: number;
  originalKey: string;
  confirmed: boolean;
};

function moveSelection(host: Host, state: GalleryState, step: number): void {
  const position = state.themeRowIndexes.indexOf(state.selectedRow);
  const next = Math.min(state.themeRowIndexes.length - 1, Math.max(0, position + step));
  state.selectedRow = state.themeRowIndexes[next];
  const selected = state.rows[state.selectedRow];
  if (selected?.type === 'theme') host.setTheme(selected.key);
  host.drawThemeGallery(state.rows, state.selectedRow, state.originalKey);
}

function handleGalleryKey(host: Host, state: GalleryState, key: { str?: string; name?: string }): boolean {
  const str = key.str ?? '';
  const name = key.name;
  if (name === 'up' || str === 'k') moveSelection(host, state, -1);
  else if (name === 'down' || str === 'j') moveSelection(host, state, 1);
  else if (name === 'pageup') moveSelection(host, state, -5);
  else if (name === 'pagedown') moveSelection(host, state, 5);
  else if (name === 'return') {
    state.confirmed = true;
    return false;
  } else if (name === 'escape' || str === 'q' || name === 'ctrl-c') {
    return false;
  }
  return true;
}

async function finalizeGallery(host: Host, state: GalleryState): Promise<void> {
  if (state.confirmed) {
    const selected = state.rows[state.selectedRow];
    if (selected?.type === 'theme') host.setTheme(selected.key);
    await host.saveConfig();
    host.showSuccess(`Theme set to ${host.theme.name} (saved)`);
    await host.delay(700);
    return;
  }
  host.setTheme(state.originalKey);
}

export async function runThemeGallery(host: Host): Promise<void> {
  const originalKey = host.themeKey;
  const groups = themeGalleryGroups(allThemeKeys());
  const rows = galleryRows(groups);
  const themeRowIndexes = rows
    .map((row, index) => (row.type === 'theme' ? index : null))
    .filter((index): index is number => index !== null);

  let selectedRow = rows.findIndex(row => row.type === 'theme' && row.key === originalKey);
  if (selectedRow < 0) selectedRow = themeRowIndexes[0];

  const state: GalleryState = {
    rows, themeRowIndexes, selectedRow, originalKey, confirmed: false,
  };

  host.drawThemeGallery(rows, selectedRow, originalKey);
  await runKeySession(host, async (key) => handleGalleryKey(host, state, key));
  await finalizeGallery(host, state);
}
