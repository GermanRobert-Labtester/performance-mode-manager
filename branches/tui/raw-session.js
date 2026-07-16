// Shared raw-mode key session for interactive screens (theme gallery, and any
// future picker that needs single-keypress navigation instead of line input).
//
// The System Monitor keeps its own raw loop because it also owns mouse
// tracking and a redraw timer; everything else should come through here so
// the enter/restore dance (readline teardown, raw mode, paused-state restore)
// lives in exactly one place.
import { createTerminalInput } from './monitor-input.js';
import { warn as logWarn } from '../shared/log.js';

/**
 * Run a key-driven session. `onKey(key)` receives parsed keys
 * ({ name, str }) and returns `false` to end the session; any other return
 * keeps it alive. The shared readline interface is closed for the duration
 * and rebuilt afterwards.
 */
export async function runKeySession(tui, onKey) {
  tui.detachRlForRawSession();

  const wasRaw = process.stdin.isRaw;
  const wasPaused = process.stdin.isPaused();
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.resume();

  const input = createTerminalInput();
  let alive = true;

  const onData = async (chunk) => {
    if (!alive || tui.hasShutDown) return;
    let keys;
    try {
      ({ keys } = input.feed(chunk));
    } catch (error) {
      logWarn('Key session input parse failed:', error?.message || error);
      return;
    }
    for (const key of keys) {
      let keep;
      try {
        keep = await onKey(key);
      } catch (error) {
        logWarn('Key session handler failed:', error?.message || error);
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
