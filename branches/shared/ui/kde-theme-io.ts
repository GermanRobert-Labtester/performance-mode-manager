// KDE kdeglobals path resolution and read.

import { parseKdeGlobals, type KdeTheme } from './kde-colors.js';
import type { FSWatcher } from 'node:fs';

export interface FileStatsLike {
  size: number;
  isFile(): boolean;
}

export interface FsPromisesLike {
  stat(path: string): Promise<FileStatsLike>;
  readFile(path: string, encoding: 'utf8'): Promise<string>;
}

export interface FsWatchLike {
  watch(
    path: string,
    options: { persistent: false },
    listener: (eventType: string, filename: string | Buffer | null) => void,
  ): FSWatcher;
}

const MAX_BYTES = 256 * 1024;
const CONFIG_FILENAME = 'kdeglobals';

function isPlainAbsolutePath(value: unknown): value is string {
  return typeof value === 'string'
    && value.startsWith('/')
    && !value.includes('\0')
    && !value.includes('..');
}

export function kdeGlobalsPath({
  env = process.env,
  home = '',
}: {
  env?: Record<string, string | undefined>;
  home?: string;
} = {}): string {
  const configHome = isPlainAbsolutePath(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME.replace(/\/+$/, '')
    : `${home}/.config`;
  return `${configHome}/${CONFIG_FILENAME}`;
}

export async function readKdeTheme({
  fsPromises,
  filePath,
}: {
  fsPromises: FsPromisesLike;
  filePath: string;
}): Promise<KdeTheme | null> {
  try {
    const stats = await fsPromises.stat(filePath);
    if (!stats.isFile() || stats.size > MAX_BYTES) return null;
    return parseKdeGlobals(await fsPromises.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}
