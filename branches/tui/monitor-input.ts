// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// Unified raw stdin parser for the System Monitor.
//
// readline's keypress emitter and a separate `data` listener fight over the same
// bytes — mouse sequences get chopped up or turned into junk key events. This
// module owns the whole stream while the monitor is open.

import { warn as logWarn } from '../shared/log.js';

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

// SGR 1006 — allow extra ;fields before M/m (Kitty, Ghostty, Windows Terminal…).
const SGR_MOUSE = /^\x1b\[<(\d+);(\d+);(\d+)(?:;[^Mm]*)*([Mm])/;

const CSI_ARROW = /^\x1b\[([ABCD])/;
const CSI_PAGE = /^\x1b\[([56])~/;

export function plainWidth(text) {
  return String(text).replace(ANSI_PATTERN, '').length;
}

// Control bytes that are ordinary keys rather than Ctrl chords. Each of these
// collides with a chord the user could otherwise bind — Tab is ctrl-i, Backspace
// is ctrl-h, Enter is ctrl-m — and in every case the plain key wins, because
// that is what the keycap says and what the rest of the app already expects.
const NAMED_CONTROL = Object.freeze({
  0x08: 'backspace',
  0x09: 'tab'
});

// 0x01..0x1a map to Ctrl+A .. Ctrl+Z.
const CTRL_CHORD = Object.freeze(Object.fromEntries(
  Array.from({ length: 26 }, (_, i) => [i + 1, `ctrl-${String.fromCharCode(97 + i)}`])
));

// Named keys (as opposed to single printable characters and ctrl-* chords) that
// interactive screens are allowed to receive.
const NAVIGATION_KEYS = new Set([
  'return', 'escape', 'backspace', 'tab',
  'up', 'down', 'left', 'right', 'pageup', 'pagedown'
]);

const MAX_PENDING = 512;
const MAX_CHUNK = 4096;
// Reasonable terminal bounds — reject garbage coordinates that would corrupt hit tests.
const MAX_MOUSE_COORD = 1000;

export function createTerminalInput() {
  let pending = '';

  const takeMouse = () => {
    const match = pending.match(SGR_MOUSE);
    if (!match) return null;
    const [, button, col, row, kind] = match;
    pending = pending.slice(match[0].length);
    if (kind !== 'M') return { consumed: true, click: null };
    const btn = Number(button);
    const colNum = Number(col);
    const rowNum = Number(row);
    if (!Number.isFinite(btn) || !Number.isFinite(colNum) || !Number.isFinite(rowNum)) {
      return { consumed: true, click: null };
    }
    if (colNum < 1 || rowNum < 1 || colNum > MAX_MOUSE_COORD || rowNum > MAX_MOUSE_COORD) {
      return { consumed: true, click: null };
    }
    // 0 = left press; 32 = left with motion (some terminals).
    if (btn !== 0 && btn !== 32) return { consumed: true, click: null };
    return {
      consumed: true,
      click: { col: colNum, row: rowNum }
    };
  };

  const takeArrow = () => {
    const match = pending.match(CSI_ARROW);
    if (!match) return null;
    pending = pending.slice(match[0].length);
    const names = { A: 'up', B: 'down', C: 'right', D: 'left' };
    return { consumed: true, key: { name: names[match[1]], str: '' } };
  };

  const takePage = () => {
    const match = pending.match(CSI_PAGE);
    if (!match) return null;
    pending = pending.slice(match[0].length);
    return {
      consumed: true,
      key: { name: match[1] === '5' ? 'pageup' : 'pagedown', str: '' }
    };
  };

  const takePrintable = () => {
    const code = pending.charCodeAt(0);
    if (!Number.isFinite(code)) {
      pending = '';
      return { consumed: true, key: null };
    }
    // NUL carries no keyboard meaning; without this it would fall through to the
    // printable path and surface as a one-character key named "\x00".
    if (code === 0) {
      pending = pending.slice(1);
      return { consumed: true, key: null };
    }
    if (code < 32) {
      if (pending[0] === '\x03') {
        pending = pending.slice(1);
        return { consumed: true, key: { name: 'ctrl-c', str: '\x03', ctrl: true } };
      }
      if (pending[0] === '\r' || pending[0] === '\n') {
        pending = pending.slice(1);
        return { consumed: true, key: { name: 'return', str: '' } };
      }
      if (pending[0] === '\x1b') return null; // wait for a full CSI / mouse seq
      const named = NAMED_CONTROL[code];
      if (named) {
        const str = pending[0];
        pending = pending.slice(1);
        return { consumed: true, key: { name: named, str } };
      }
      // Everything else in C0 is a Ctrl chord: the tty sends the letter's
      // position in the alphabet, so 0x0b is Ctrl+K. Enter/Tab/Backspace are
      // handled above precisely because they collide with ctrl-m/i/h and are
      // ordinary keys in their own right.
      const chord = CTRL_CHORD[code];
      if (chord) {
        const str = pending[0];
        pending = pending.slice(1);
        return { consumed: true, key: { name: chord, str, ctrl: true } };
      }
      pending = pending.slice(1);
      return { consumed: true, key: null };
    }
    // DEL is what most terminals actually send for Backspace.
    if (code === 0x7f) {
      pending = pending.slice(1);
      return { consumed: true, key: { name: 'backspace', str: '' } };
    }
    // Drop non-printable Unicode beyond basic multilingual plane BMP printables.
    if (code > 0xffff) {
      pending = pending.slice(1);
      return { consumed: true, key: null };
    }
    const ch = pending[0];
    pending = pending.slice(1);
    // Only allow keyboard-ish characters (ASCII printables + common latin-1 letters).
    if (code > 126 && code < 160) {
      return { consumed: true, key: null };
    }
    return { consumed: true, key: { name: ch, str: ch } };
  };

  return {
    feed(chunk) {
      // Cap inbound chunks so a runaway paste/flood cannot balloon memory.
      const raw = String(chunk ?? '');
      const safeChunk = raw.length > MAX_CHUNK ? raw.slice(0, MAX_CHUNK) : raw;
      // Strip C1 controls other than ESC; keep ESC for CSI parsing.
      const filtered = safeChunk.replace(/[\u0080-\u009f]/g, '');
      pending += filtered;
      if (pending.length > MAX_PENDING * 2) pending = pending.slice(-MAX_PENDING);

      const clicks = [];
      const keys = [];

      while (pending.length > 0) {
        const mouse = takeMouse();
        if (mouse) {
          if (mouse.click) clicks.push(mouse.click);
          continue;
        }

        const arrow = takeArrow();
        if (arrow) {
          if (arrow.key) keys.push(arrow.key);
          continue;
        }

        const page = takePage();
        if (page) {
          if (page.key) keys.push(page.key);
          continue;
        }

        if (pending.startsWith('\x1b[<') && !/[Mm]/.test(pending)) {
          // Partial SGR mouse report — wait for the terminating M/m.
          if (pending.length > MAX_PENDING) pending = '';
          break;
        }
        if (pending.startsWith('\x1b[') && pending.length < 4) {
          break;
        }
        if (pending.startsWith('\x1b')) {
          if (pending.length === 1) {
            // A lone ESC with nothing following in this chunk is a standalone
            // Escape keypress — CSI/mouse sequences arrive as one atomic write,
            // so there is nothing left to wait for.
            pending = '';
            keys.push({ name: 'escape', str: '\x1b' });
            continue;
          }
          // Unrecognised escape — skip ESC and retry.
          pending = pending.slice(1);
          continue;
        }

        const printable = takePrintable();
        if (printable) {
          if (printable.key) {
            // Only pass through printable ASCII / single BMP chars plus the
            // named control keys interactive screens navigate with.
            const name = printable.key.name;
            if (typeof name === 'string' && (name.length === 1 || NAVIGATION_KEYS.has(name) || name.startsWith('ctrl-'))) {
              keys.push(printable.key);
            }
          }
          continue;
        }
        break;
      }

      if (pending.length > MAX_PENDING) pending = '';
      return { clicks, keys };
    },
    reset() {
      pending = '';
    }
  };
}

export function hitTest(targets, click) {
  if (!click || !Number.isFinite(click.row) || !Number.isFinite(click.col) || !Array.isArray(targets)) {
    return null;
  }
  const matches = targets.filter(target =>
    target
    && click.row === target.row
    && Number.isFinite(target.colStart)
    && Number.isFinite(target.colEnd)
    && click.col >= target.colStart
    && click.col <= target.colEnd
  );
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
    logWarn('Failed to enable mouse tracking:', error?.message || error);
  }
}

export function disableMouse(out = process.stdout) {
  try {
    out?.write?.(DISABLE_MOUSE);
  } catch (error) {
    logWarn('Failed to disable mouse tracking:', error?.message || error);
  }
}

export default {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse
};