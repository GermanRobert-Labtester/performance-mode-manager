// KDE colour-scheme sync.
//
// The initial read only. Subsequent changes arrive the other way, as a
// 'kde-theme-changed' push from main.js — the renderer cannot poll a file it
// has no fs to read.

import type { IpcRegistrar } from './contracts.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { readKdeTheme, readUserThemes, asKdeTheme, asUserThemes, safeIpc } = deps;

  ipcMain.handle('getKdeTheme', () => safeIpc(async () => {
    // A null theme is success with nothing to apply: the user is on GNOME,
    // or has no kdeglobals yet. Only a thrown error is a failure, and
    // safeIpc owns that.
    return { success: true, theme: asKdeTheme(await readKdeTheme()) };
  }));

  // Read on demand rather than cached at boot, so dropping a theme file in
  // and reopening Settings shows it without restarting the app.
  ipcMain.handle('getUserThemes', () => safeIpc(async () => {
    return { success: true, themes: asUserThemes(await readUserThemes()) };
  }));
};
