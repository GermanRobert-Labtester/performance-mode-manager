// Byte-level parsers for createTerminalInput (mouse / CSI / printable).
import {
  takeMouse,
  takeArrow,
  takePage,
  takePrintable,
  acceptKey,
  handleEscapePrefix,
  MAX_PENDING,
  MAX_CHUNK,
  type BufferState,
  type KeyEvent,
  type MouseClick,
  type ParseResult,
} from './monitor-input-tokens.js';

export {
  SGR_MOUSE,
  CSI_ARROW,
  CSI_PAGE,
  NAMED_CONTROL,
  CTRL_CHORD,
  NAVIGATION_KEYS,
  MAX_PENDING,
  MAX_CHUNK,
  MAX_MOUSE_COORD,
  takeMouse,
  takeArrow,
  takePage,
  takePrintable,
} from './monitor-input-tokens.js';

export type { KeyEvent, MouseClick, ParseResult, BufferState };

function appendChunk(state: BufferState, chunk: unknown): void {
  const raw = String(chunk ?? '');
  const safeChunk = raw.length > MAX_CHUNK ? raw.slice(0, MAX_CHUNK) : raw;
  // Strip C1 controls other than ESC; keep ESC for CSI parsing.
  const filtered = safeChunk.replace(/[\u0080-\u009f]/g, '');
  state.pending += filtered;
  if (state.pending.length > MAX_PENDING * 2) state.pending = state.pending.slice(-MAX_PENDING);
}

function tryCsiToken(
  state: BufferState,
  keys: KeyEvent[],
  clicks: MouseClick[],
): boolean {
  const mouse = takeMouse(state);
  if (mouse) {
    if (mouse.click) clicks.push(mouse.click);
    return true;
  }

  const arrow = takeArrow(state);
  if (arrow) {
    if (arrow.key) keys.push(arrow.key);
    return true;
  }

  const page = takePage(state);
  if (page) {
    if (page.key) keys.push(page.key);
    return true;
  }

  return false;
}

function drainPending(state: BufferState, clicks: MouseClick[], keys: KeyEvent[]): void {
  while (state.pending.length > 0) {
    if (tryCsiToken(state, keys, clicks)) continue;

    const esc = handleEscapePrefix(state, keys);
    if (esc === 'break') break;
    if (esc === 'continue') continue;

    const printable = takePrintable(state);
    if (printable) {
      if (acceptKey(printable.key)) keys.push(printable.key);
      continue;
    }
    break;
  }
}

export function feedBuffer(state: BufferState, chunk: unknown): { clicks: MouseClick[]; keys: KeyEvent[] } {
  appendChunk(state, chunk);

  const clicks: MouseClick[] = [];
  const keys: KeyEvent[] = [];
  drainPending(state, clicks, keys);

  if (state.pending.length > MAX_PENDING) state.pending = '';
  return { clicks, keys };
}
