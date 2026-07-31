// Main-process side of KDE colour-scheme sync: find ~/.config/kdeglobals,
// read it, and report a settled palette whenever the user changes their
// colour scheme.
//
// Pairs with kde-colors.js, which owns the parsing and stays pure. This
// module owns only the I/O, with `fs` injected so the watch behaviour is
// testable without a real desktop.

export { kdeGlobalsPath, readKdeTheme } from './kde-theme-io.js';
export { createKdeThemeSource, type KdeThemeSource } from './kde-theme-watch.js';
