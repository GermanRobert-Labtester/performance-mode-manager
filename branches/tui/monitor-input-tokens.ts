// Token extractors for createTerminalInput (mouse / CSI / control / printable).

const ESC = String.fromCharCode(0x1b);
export const SGR_MOUSE = new RegExp(`^${ESC}\\[<(\\d+);(\\d+);(\\d+)(?:;[^Mm]*)*([Mm])`);
export const CSI_ARROW = new RegExp(`^${ESC}\\[([ABCD])`);
export const CSI_PAGE = new RegExp(`^${ESC}\\[([56])~`);

// Control bytes that are ordinary keys rather than Ctrl chords.
export const NAMED_CONTROL: Readonly<Record<number, string>> = Object.freeze({
  0x08: 'backspace',
  0x09: 'tab',
});

// 0x01..0x1a map to Ctrl+A .. Ctrl+Z.
export const CTRL_CHORD = Object.freeze(Object.fromEntries(
  Array.from({ length: 26 }, (_, i) => [i + 1, `ctrl-${String.fromCharCode(97 + i)}`]),
));

export const NAVIGATION_KEYS = new Set([
  'return', 'escape', 'backspace', 'tab',
  'up', 'down', 'left', 'right', 'pageup', 'pagedown',
]);

export const MAX_PENDING = 512;
export const MAX_CHUNK = 4096;
export const MAX_MOUSE_COORD = 1000;

export type KeyEvent = {
  name: string;
  str: string;
  ctrl?: boolean;
};

export interface MouseClick {
  row: number;
  col: number;
}

export type ParseResult =
  | { consumed: true; click?: MouseClick | null; key?: KeyEvent | null }
  | null;

export type BufferState = { pending: string };

function consumeOne(state: BufferState): string {
  const ch = state.pending[0];
  state.pending = state.pending.slice(1);
  return ch;
}

export function takeMouse(state: BufferState): ParseResult {
  const match = state.pending.match(SGR_MOUSE);
  if (!match) return null;
  const [, button, col, row, kind] = match;
  state.pending = state.pending.slice(match[0].length);
  if (kind !== 'M') return { consumed: true, click: null };

  const btn = Number(button);
  const colNum = Number(col);
  const rowNum = Number(row);
  const finite = Number.isFinite(btn) && Number.isFinite(colNum) && Number.isFinite(rowNum);
  const inBounds = colNum >= 1 && rowNum >= 1 && colNum <= MAX_MOUSE_COORD && rowNum <= MAX_MOUSE_COORD;
  // 0 = left press; 32 = left with motion (some terminals).
  const leftClick = btn === 0 || btn === 32;
  if (!finite || !inBounds || !leftClick) return { consumed: true, click: null };

  return { consumed: true, click: { col: colNum, row: rowNum } };
}

export function takeArrow(state: BufferState): ParseResult {
  const match = state.pending.match(CSI_ARROW);
  if (!match) return null;
  state.pending = state.pending.slice(match[0].length);
  const names: Record<string, string> = { A: 'up', B: 'down', C: 'right', D: 'left' };
  return { consumed: true, key: { name: names[match[1]], str: '' } };
}

export function takePage(state: BufferState): ParseResult {
  const match = state.pending.match(CSI_PAGE);
  if (!match) return null;
  state.pending = state.pending.slice(match[0].length);
  return {
    consumed: true,
    key: { name: match[1] === '5' ? 'pageup' : 'pagedown', str: '' },
  };
}

function takeControlByte(state: BufferState, code: number): ParseResult {
  const head = state.pending[0];
  let result: ParseResult = null;

  if (head === '\x03') {
    consumeOne(state);
    result = { consumed: true, key: { name: 'ctrl-c', str: '\x03', ctrl: true } };
  } else if (head === '\r' || head === '\n') {
    consumeOne(state);
    result = { consumed: true, key: { name: 'return', str: '' } };
  } else if (head === '\x1b') {
    result = null; // wait for a full CSI / mouse seq
  } else if (NAMED_CONTROL[code]) {
    const str = consumeOne(state);
    result = { consumed: true, key: { name: NAMED_CONTROL[code], str } };
  } else if (CTRL_CHORD[code]) {
    const str = consumeOne(state);
    result = { consumed: true, key: { name: CTRL_CHORD[code], str, ctrl: true } };
  } else {
    consumeOne(state);
    result = { consumed: true, key: null };
  }

  return result;
}

function keyFromCode(state: BufferState, code: number): ParseResult {
  // DEL is what most terminals actually send for Backspace.
  if (code === 0x7f) {
    consumeOne(state);
    return { consumed: true, key: { name: 'backspace', str: '' } };
  }
  // Drop non-printable Unicode beyond basic multilingual plane BMP printables.
  if (code > 0xffff) {
    consumeOne(state);
    return { consumed: true, key: null };
  }

  const ch = consumeOne(state);
  // Only allow keyboard-ish characters (ASCII printables + common latin-1 letters).
  if (code > 126 && code < 160) return { consumed: true, key: null };
  return { consumed: true, key: { name: ch, str: ch } };
}

export function takePrintable(state: BufferState): ParseResult {
  const code = state.pending.charCodeAt(0);
  let result: ParseResult;

  if (!Number.isFinite(code)) {
    state.pending = '';
    result = { consumed: true, key: null };
  } else if (code === 0) {
    // NUL carries no keyboard meaning.
    consumeOne(state);
    result = { consumed: true, key: null };
  } else if (code < 32) {
    result = takeControlByte(state, code);
  } else {
    result = keyFromCode(state, code);
  }

  return result;
}

export function acceptKey(key: KeyEvent | null | undefined): key is KeyEvent {
  if (!key || typeof key.name !== 'string') return false;
  return key.name.length === 1 || NAVIGATION_KEYS.has(key.name) || key.name.startsWith('ctrl-');
}

export function handleEscapePrefix(state: BufferState, keys: KeyEvent[]): 'break' | 'continue' | 'none' {
  if (state.pending.startsWith('\x1b[<') && !/[Mm]/.test(state.pending)) {
    // Partial SGR mouse report — wait for the terminating M/m.
    if (state.pending.length > MAX_PENDING) state.pending = '';
    return 'break';
  }
  if (state.pending.startsWith('\x1b[') && state.pending.length < 4) return 'break';
  if (!state.pending.startsWith('\x1b')) return 'none';

  if (state.pending.length === 1) {
    // A lone ESC with nothing following in this chunk is a standalone Escape keypress.
    state.pending = '';
    keys.push({ name: 'escape', str: '\x1b' });
    return 'continue';
  }
  // Unrecognised escape — skip ESC and retry.
  state.pending = state.pending.slice(1);
  return 'continue';
}
