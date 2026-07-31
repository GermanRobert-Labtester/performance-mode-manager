// KDE theme directory watcher (debounced).

import type { FSWatcher } from 'node:fs';
import { readKdeTheme, type FsPromisesLike, type FsWatchLike } from './kde-theme-io.js';
import type { KdeTheme } from './kde-colors.js';

export interface KdeThemeSource {
  read(): Promise<KdeTheme | null>;
  start(): void;
  stop(): void;
}

const DEFAULT_DEBOUNCE_MS = 150;

function makeSchedule(args: {
  read: () => Promise<KdeTheme | null>;
  onChange: (theme: KdeTheme) => void;
  debounceMs: number;
  isStopped: () => boolean;
  logWarn: (...args: unknown[]) => void;
}): { schedule: () => void; clear: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      args.read().then(theme => {
        if (theme && !args.isStopped()) args.onChange(theme);
      }).catch(error => args.logWarn('KDE theme read failed:', error));
    }, args.debounceMs);
    timer.unref?.();
  };
  const clear = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return { schedule, clear };
}

function attachDirectoryWatcher(args: {
  fs: FsWatchLike;
  directory: string;
  filename: string;
  schedule: () => void;
  logWarn: (...args: unknown[]) => void;
  onWatcherLost: () => void;
}): FSWatcher {
  const next = args.fs.watch(args.directory, { persistent: false }, (_eventType, changed) => {
    if (changed === null || changed === args.filename) args.schedule();
  });
  next.on('error', (error: Error) => {
    args.logWarn('KDE theme watch failed:', error);
    args.onWatcherLost();
  });
  return next;
}

export function createKdeThemeSource({
  fs,
  fsPromises,
  filePath,
  onChange,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  logWarn = () => {},
}: {
  fs: FsWatchLike;
  fsPromises: FsPromisesLike;
  filePath: string;
  onChange: (theme: KdeTheme) => void;
  debounceMs?: number;
  logWarn?: (...args: unknown[]) => void;
}): KdeThemeSource {
  const directory = filePath.slice(0, filePath.lastIndexOf('/')) || '/';
  const filename = filePath.slice(filePath.lastIndexOf('/') + 1);

  let watcher: FSWatcher | null = null;
  let stopped = false;
  const read = () => readKdeTheme({ fsPromises, filePath });
  const { schedule, clear } = makeSchedule({
    read,
    onChange,
    debounceMs,
    isStopped: () => stopped,
    logWarn,
  });

  function start(): void {
    if (watcher || stopped) return;
    try {
      watcher = attachDirectoryWatcher({
        fs,
        directory,
        filename,
        schedule,
        logWarn,
        onWatcherLost: () => { watcher = null; },
      });
    } catch (error) {
      logWarn('KDE theme watch unavailable:', error);
      watcher = null;
    }
  }

  function stop(): void {
    stopped = true;
    clear();
    watcher?.close();
    watcher = null;
  }

  return { read, start, stop };
}
