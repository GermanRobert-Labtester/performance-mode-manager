// Main-process side of KDE colour-scheme sync: find ~/.config/kdeglobals,
// read it, and report a settled palette whenever the user changes their
// colour scheme.
//
// Pairs with kde-colors.js, which owns the parsing and stays pure. This
// module owns only the I/O, with `fs` injected so the watch behaviour is
// testable without a real desktop.
//
// NOT for the renderer: it imports nothing itself, but callers hand it `fs`.
// The sandboxed renderer has no fs and must receive the parsed result over
// IPC instead (tests/gui-import-graph.test.js enforces this).
//
// On safe-path: branches/shared/safe-path.js deliberately allowlists only
// /proc, /sys and two /etc files, so routing a path under $HOME through it
// would simply throw. Widening those roots to cover a cosmetic feature would
// weaken the guard for every privileged caller that depends on it. Instead
// this path is never taken from a caller — it is built here from the home
// directory and a constant filename, and the one external input
// (XDG_CONFIG_HOME) must be a plain absolute path or it is ignored.

import { parseKdeGlobals } from './kde-colors.js';

// KDE rewrites kdeglobals several times for a single colour-scheme change —
// once per settings module that touches it. Restyling on each write flickers
// the window and can latch a half-written palette, so only the settled
// result is reported.
const DEFAULT_DEBOUNCE_MS = 150;

// A real kdeglobals is a few KB. This cap exists so a junk or hostile file
// in its place cannot be pulled into memory before we discover it is not a
// colour scheme.
const MAX_BYTES = 256 * 1024;

const CONFIG_FILENAME = 'kdeglobals';

/**
 * Is this a plain absolute path we are willing to build on?
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainAbsolutePath(value) {
  return typeof value === 'string'
    && value.startsWith('/')
    && !value.includes('\0')
    && !value.includes('..');
}

/**
 * Resolve the kdeglobals location per the XDG base-directory spec.
 *
 * @param {{ env?: Record<string, string|undefined>, home?: string }} options
 * @returns {string} absolute path to kdeglobals
 */
export function kdeGlobalsPath({ env = process.env, home = '' } = {}) {
  // The spec says a relative XDG_CONFIG_HOME must be ignored, which also
  // spares us joining whatever else might be sitting in that variable.
  const configHome = isPlainAbsolutePath(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME.replace(/\/+$/, '')
    : `${home}/.config`;
  return `${configHome}/${CONFIG_FILENAME}`;
}

/**
 * Read and parse kdeglobals.
 *
 * @param {{ fsPromises: object, filePath: string }} options
 * @returns {Promise<{ dark: boolean, tokens: Record<string,string> } | null>}
 *   `null` whenever no usable palette is available. Absence is the ordinary
 *   case, not a fault: on GNOME, on a headless box, or before KDE has ever
 *   written a scheme, there is simply nothing to follow. The caller keeps
 *   its current theme.
 */
export async function readKdeTheme({ fsPromises, filePath }) {
  try {
    const stats = await fsPromises.stat(filePath);
    if (!stats.isFile() || stats.size > MAX_BYTES) return null;
    return parseKdeGlobals(await fsPromises.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Watch kdeglobals and report settled colour-scheme changes.
 *
 * @param {object} options
 * @param {object} options.fs - node:fs (injected for testability)
 * @param {object} options.fsPromises - node:fs/promises
 * @param {string} options.filePath - absolute path to kdeglobals
 * @param {(theme: { dark: boolean, tokens: Record<string,string> }) => void} options.onChange
 * @param {number} [options.debounceMs]
 * @param {(...args: unknown[]) => void} [options.logWarn]
 * @returns {{ read: () => Promise<object|null>, start: () => void, stop: () => void }}
 */
export function createKdeThemeSource({
  fs,
  fsPromises,
  filePath,
  onChange,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  logWarn = () => {}
}) {
  const directory = filePath.slice(0, filePath.lastIndexOf('/')) || '/';
  const filename = filePath.slice(filePath.lastIndexOf('/') + 1);

  let watcher = null;
  let timer = null;
  let stopped = false;

  const read = () => readKdeTheme({ fsPromises, filePath });

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      read().then(theme => {
        // A null here means the rewrite left something unparseable. Holding
        // the current theme beats blanking the window over a config the user
        // is probably mid-way through editing.
        if (theme && !stopped) onChange(theme);
      }).catch(error => logWarn('KDE theme read failed:', error));
    }, debounceMs);
    // Never let a pending restyle hold the process open at quit.
    timer.unref?.();
  }

  function start() {
    if (watcher || stopped) return;
    try {
      // Watch the *directory*, not the file. KDE saves kdeglobals by writing
      // a temporary file and renaming it over the original, which detaches
      // any watch bound to the original inode — the file watch would go
      // silent after the very first colour-scheme change.
      watcher = fs.watch(directory, { persistent: false }, (_eventType, changed) => {
        // `changed` is null on some platforms/overflows; treat that as
        // "something moved, go look" rather than dropping the event.
        if (changed === null || changed === filename) schedule();
      });
      watcher.on('error', error => {
        logWarn('KDE theme watch failed:', error);
        watcher = null;
      });
    } catch (error) {
      // No ~/.config at all, or no permission to watch it. Sync is simply
      // unavailable; the app keeps whatever theme it has.
      logWarn('KDE theme watch unavailable:', error);
      watcher = null;
    }
  }

  function stop() {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    watcher?.close();
    watcher = null;
  }

  return { read, start, stop };
}
