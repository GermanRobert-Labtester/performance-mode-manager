// Terminal mouse support for the System Monitor.
//
// This uses SGR (1006) encoding rather than the original X10 scheme, because
// X10 packs each coordinate into a single byte and silently misreports any
// click past column 223 — which any maximised terminal comfortably exceeds.
//
// Mouse tracking is a mode the terminal stays in until told otherwise, so it is
// enabled and disabled in the same enter/exit pattern as the alternate screen
// buffer. Leaving it on would spray escape sequences into the user's shell.

const ENABLE = '\x1b[?1000h\x1b[?1006h';
const DISABLE = '\x1b[?1006l\x1b[?1000l';

// Press events for the left button. 'M' is press and 'm' is release; acting on
// both would fire every click twice.
const SGR_CLICK = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;

export function enableMouse(out = process.stdout) {
  out.write(ENABLE);
}

export function disableMouse(out = process.stdout) {
  out.write(DISABLE);
}

// Node's keypress parser has no idea what these sequences are and emits junk
// keys for them, so the keyboard handler needs to recognise and drop them.
export function isMouseSequence(sequence) {
  return typeof sequence === 'string' && sequence.includes('\x1b[<');
}

export function parseClicks(chunk) {
  const text = String(chunk);
  const clicks = [];
  let match;
  SGR_CLICK.lastIndex = 0;
  while ((match = SGR_CLICK.exec(text)) !== null) {
    const [, button, col, row, kind] = match;
    if (kind === 'M' && Number(button) === 0) {
      clicks.push({ col: Number(col), row: Number(row) });
    }
  }
  return clicks;
}

// Targets are registered against absolute screen rows during render. Rows and
// columns from the terminal are 1-indexed.
export function hitTest(targets, click) {
  const hit = targets.find(target =>
    target.row === click.row &&
    click.col >= target.colStart &&
    click.col <= target.colEnd
  );
  return hit ? hit.action : null;
}

export default { enableMouse, disableMouse, isMouseSequence, parseClicks, hitTest };
