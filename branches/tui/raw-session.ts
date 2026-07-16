// Shared raw-mode key session for interactive screens.
// Fully typed session helper; `tui` host remains loosely typed (shared/app boundary).
import { createTerminalInput } from './monitor-input.js';
import { warn as logWarn } from '../shared/log.js';

export interface TerminalKey {
  name?: string;
  str?: string;
  [key: string]: unknown;
}

/** Host surface required from PerformanceModeTUI (duck-typed). */
export interface KeySessionHost {
  detachRlForRawSession: () => void;
  attachRl: () => void;
  delay: (ms: number) => Promise<void>;
  hasShutDown?: boolean;
  running?: boolean;
}

export type KeySessionHandler = (
  key: TerminalKey,
) => boolean | void | Promise<boolean | void>;

/**
 * Run a key-driven session. `onKey(key)` returns `false` to end the session.
 */
export async function runKeySession(
  tui: KeySessionHost,
  onKey: KeySessionHandler,
): Promise<void> {
  tui.detachRlForRawSession();

  const wasRaw = process.stdin.isRaw;
  const wasPaused = process.stdin.isPaused();
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.resume();

  const input = createTerminalInput();
  let alive = true;

  const onData = async (chunk: string | Buffer) => {
    if (!alive || tui.hasShutDown) return;
    let keys: TerminalKey[];
    try {
      ({ keys } = input.feed(chunk));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn('Key session input parse failed:', message);
      return;
    }
    for (const key of keys) {
      let keep: boolean | void;
      try {
        keep = await onKey(key);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        logWarn('Key session handler failed:', message);
        keep = false;
      }
      if (keep === false) {
        alive = false;
        return;
      }
    }
  };

  process.stdin.on('data', onData);
  try {
    while (alive && !tui.hasShutDown && tui.running) {
      await tui.delay(40);
    }
  } finally {
    alive = false;
    input.reset();
    process.stdin.removeListener('data', onData);
    try {
      if (process.stdin.isTTY) process.stdin.setRawMode(wasRaw);
    } catch {
      // stdin may already be closed during shutdown
    }
    if (wasPaused) process.stdin.pause();
    tui.attachRl();
  }
}
