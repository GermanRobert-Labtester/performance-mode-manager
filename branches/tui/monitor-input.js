// Unified raw stdin parser for the System Monitor.
//
// readline's keypress emitter and a separate `data` listener fight over the same
// bytes — mouse sequences get chopped up or turned into junk key events. This
// module owns the whole stream while the monitor is open.

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

// SGR 1006 — allow extra ;fields before M/m (Kitty, Ghostty, Windows Terminal…).
const SGR_MOUSE = /^\x1b\[<(\d+);(\d+);(\d+)(?:;[^Mm]*)*([Mm])/;

const CSI_ARROW = /^\x1b\[([ABCD])/;
const CSI_PAGE = /^\x1b\[([56])~/;

export function plainWidth(text) {
  return String(text).replace(ANSI_PATTERN, '').length;
}

export function createTerminalInput() {
  let pending = '';

  const takeMouse = () => {
    const match = pending.match(SGR_MOUSE);
    if (!match) return null;
    const [, button, col, row, kind] = match;
    pending = pending.slice(match[0].length);
    if (kind !== 'M') return { consumed: true, click: null };
    const btn = Number(button);
    // 0 = left press; 32 = left with motion (some terminals).
    if (btn !== 0 && btn !== 32) return { consumed: true, click: null };
    return {
      consumed: true,
      click: { col: Number(col), row: Number(row) }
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
    if (code < 32 && code !== 0) {
      if (pending[0] === '\x03') {
        pending = pending.slice(1);
        return { consumed: true, key: { name: 'ctrl-c', str: '\x03', ctrl: true } };
      }
      if (pending[0] === '\x1b') return null; // wait for a full CSI / mouse seq
      pending = pending.slice(1);
      return { consumed: true, key: null };
    }
    const ch = pending[0];
    pending = pending.slice(1);
    return { consumed: true, key: { name: ch, str: ch } };
  };

  return {
    feed(chunk) {
      pending += String(chunk);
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
          if (printable.key) keys.push(printable.key);
          continue;
        }
        break;
      }

      if (pending.length > 512) pending = '';
      return { clicks, keys };
    },
    reset() {
      pending = '';
    }
  };
}

export function hitTest(targets, click) {
  const matches = targets.filter(target =>
    click.row === target.row &&
    click.col >= target.colStart &&
    click.col <= target.colEnd
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => (a.colEnd - a.colStart) - (b.colEnd - b.colStart));
  return matches[0].action;
}

export const ENABLE_MOUSE = '\x1b[?1000h\x1b[?1002h\x1b[?1006h';
export const DISABLE_MOUSE = '\x1b[?1002l\x1b[?1006l\x1b[?1000l';

export function enableMouse(out = process.stdout) {
  out.write(ENABLE_MOUSE);
}

export function disableMouse(out = process.stdout) {
  out.write(DISABLE_MOUSE);
}

export default {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse
};