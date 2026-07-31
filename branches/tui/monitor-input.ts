// Unified raw stdin parser for the System Monitor.
//
// readline's keypress emitter and a separate `data` listener fight over the same
// bytes — mouse sequences get chopped up or turned into junk key events. This
// module owns the whole stream while the monitor is open.

import { warn as logWarn } from '../shared/log.js';
import {
  feedBuffer,
  type BufferState,
  type KeyEvent,
  type MouseClick,
} from './monitor-input-parse.js';

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

export function plainWidth(text: unknown): number {
  return String(text).replace(ANSI_PATTERN, '').length;
}

export type { KeyEvent, MouseClick };

export function createTerminalInput() {
  const state: BufferState = { pending: '' };

  return {
    feed(chunk: unknown) {
      return feedBuffer(state, chunk);
    },
    reset() {
      state.pending = '';
    },
  };
}

export interface HitTarget {
  row: number;
  colStart: number;
  colEnd: number;
  action: string;
}

function isValidClick(click: MouseClick | null | undefined): click is MouseClick {
  return Boolean(click && Number.isFinite(click.row) && Number.isFinite(click.col));
}

function targetMatches(target: HitTarget | null | undefined, click: MouseClick): target is HitTarget {
  if (!target) return false;
  if (click.row !== target.row) return false;
  if (!Number.isFinite(target.colStart) || !Number.isFinite(target.colEnd)) return false;
  return click.col >= target.colStart && click.col <= target.colEnd;
}

export function hitTest(
  targets: readonly (HitTarget | null | undefined)[] | null | undefined,
  click: MouseClick | null | undefined,
): string | null {
  if (!isValidClick(click) || !Array.isArray(targets)) return null;
  const matches = targets.filter((target): target is HitTarget => targetMatches(target, click));
  if (matches.length === 0) return null;
  matches.sort((a, b) => (a.colEnd - a.colStart) - (b.colEnd - b.colStart));
  return matches[0].action;
}

export const ENABLE_MOUSE = '\x1b[?1000h\x1b[?1002h\x1b[?1006h';
export const DISABLE_MOUSE = '\x1b[?1002l\x1b[?1006l\x1b[?1000l';

export function enableMouse(out = process.stdout) {
  try {
    out?.write?.(ENABLE_MOUSE);
  } catch (error) {
    logWarn('Failed to enable mouse tracking:', error instanceof Error ? error.message : error);
  }
}

export function disableMouse(out = process.stdout) {
  try {
    out?.write?.(DISABLE_MOUSE);
  } catch (error) {
    logWarn('Failed to disable mouse tracking:', error instanceof Error ? error.message : error);
  }
}

export default {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse,
};
