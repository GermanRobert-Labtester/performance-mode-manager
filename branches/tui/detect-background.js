// Asks the terminal what colour its background is (OSC 11), so the TUI can
// default to a readable palette instead of assuming dark.
//
// The GUI's equivalent is KDE colour-scheme sync; a TUI has no desktop
// config to consult and may be running over SSH inside someone else's
// terminal, so it asks the terminal directly.
//
// Two things make this less simple than it looks:
//
//  1. xterm answers with 16-bit channels ("rgb:1b1b/1d1d/1e1e"). Reading
//     those as 8-bit is wrong by a factor of 257, so channel width is
//     measured and scaled rather than assumed.
//  2. Plenty of terminals never answer at all, and SSH sessions answer
//     slowly. The query is therefore strictly best-effort behind a short
//     timeout — startup must never block on it.

// What we assume when the terminal will not say. Terminals have been dark by
// default for decades, and light text on a dark background degrades more
// gracefully on a light terminal than the reverse.
export const DEFAULT_DARK = true;

// Short on purpose: this sits in the startup path. A terminal that has not
// answered within this window is treated as one that never will.
const DEFAULT_TIMEOUT_MS = 100;

// ITU-R BT.601 perceived brightness, matching kde-colors.js so both
// front-ends draw the dark/light line in the same place.
const DARK_LUMINANCE_THRESHOLD = 128;

// OSC 11 reply: ESC ] 11 ; <colour> (ST | BEL). The colour is either
// "rgb:R/G/B" with 1-4 hex digits per channel, or "#rrggbb". The control
// characters are the protocol here — ESC and BEL are what frames the reply —
// so they are matched literally rather than stripped.
// eslint-disable-next-line no-control-regex -- ESC/BEL are the OSC framing
const OSC11_RGB = /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\x1b\\|\x07|$)/i;
// eslint-disable-next-line no-control-regex -- ESC/BEL are the OSC framing
const OSC11_HEX = /\x1b\]11;#([0-9a-f]{6})(?:\x1b\\|\x07|$)/i;

/**
 * Scale a hex channel of any width to 0-255.
 * "f" (4-bit), "ff" (8-bit), "fff" (12-bit) and "ffff" (16-bit) all mean
 * full intensity, so the divisor is the maximum for the width given.
 *
 * @param {string} raw
 * @returns {number}
 */
function channelTo8Bit(raw) {
  const max = (16 ** raw.length) - 1;
  return Math.round((parseInt(raw, 16) / max) * 255);
}

const toHex = value => value.toString(16).padStart(2, '0');

/**
 * Parse an OSC 11 reply into a background colour and a dark/light verdict.
 *
 * @param {unknown} text - raw bytes read from the terminal
 * @returns {{ hex: string, dark: boolean } | null} null when `text` holds no
 *   usable reply. Never throws: this is terminal output, not our data.
 */
export function parseOsc11Response(text) {
  if (typeof text !== 'string' || text === '') return null;

  let r, g, b;
  const rgb = OSC11_RGB.exec(text);
  if (rgb) {
    [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(channelTo8Bit);
  } else {
    const hex = OSC11_HEX.exec(text);
    if (!hex) return null;
    const digits = hex[1];
    r = parseInt(digits.slice(0, 2), 16);
    g = parseInt(digits.slice(2, 4), 16);
    b = parseInt(digits.slice(4, 6), 16);
  }

  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return {
    hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
    dark: luminance < DARK_LUMINANCE_THRESHOLD
  };
}

/**
 * Ask the terminal for its background colour.
 *
 * @param {object} [options]
 * @param {NodeJS.ReadStream} [options.stdin]
 * @param {NodeJS.WriteStream} [options.stdout]
 * @param {number} [options.timeoutMs]
 * @param {(message: string) => void} [options.logNotice]
 * @returns {Promise<{ dark: boolean, hex: string|null, source: 'osc11'|'timeout'|'not-a-tty' }>}
 *   Always resolves — never rejects, and never waits longer than
 *   `timeoutMs`. `source` tells the caller whether the answer was real.
 */
export function queryTerminalBackground({
  stdin = process.stdin,
  stdout = process.stdout,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  logNotice = () => {}
} = {}) {
  // With no TTY there is nothing to ask, and writing the query anyway would
  // push an escape sequence into whatever is consuming our output.
  if (!stdin.isTTY) {
    return Promise.resolve({ dark: DEFAULT_DARK, hex: null, source: 'not-a-tty' });
  }

  return new Promise(resolve => {
    const wasRaw = stdin.isRaw === true;
    // Reading the reply means resuming stdin, and leaving it resumed keeps
    // the event loop alive — a caller that is otherwise done then never
    // exits. So the flow state is restored alongside raw mode.
    //
    // This reads `readableFlowing` rather than the more obvious isPaused():
    // a fresh process.stdin has readableFlowing === null and isPaused() ===
    // false, so isPaused() cannot tell "nobody has read this yet" (must
    // pause it back) from "someone is reading it" (must not). Only `true`
    // means somebody is already consuming stdin.
    const wasFlowing = stdin.readableFlowing === true;
    let buffer = '';
    let settled = false;
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stdin.removeListener('data', onData);
      // Restoring raw mode matters: the readline prompt that follows is
      // unusable if we leave the terminal in the mode we borrowed.
      try {
        if (stdin.isTTY) stdin.setRawMode(wasRaw);
      } catch {
        // stdin can close under us during shutdown; nothing to restore then.
      }
      if (!wasFlowing) stdin.pause();
      resolve(result);
    };

    function onData(chunk) {
      // The reply is not guaranteed to arrive in a single read.
      buffer += String(chunk);
      const parsed = parseOsc11Response(buffer);
      if (parsed) finish({ ...parsed, source: 'osc11' });
    }

    try {
      if (!wasRaw) stdin.setRawMode(true);
      stdin.resume();
      stdin.on('data', onData);
      // ESC ] 11 ; ? BEL — "what is your background colour?"
      stdout.write('\x1b]11;?\x07');
    } catch {
      finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
      return;
    }

    timer = setTimeout(() => {
      // Said out loud rather than silently: if the theme is not what the
      // user expected, this line is the explanation.
      logNotice(`Terminal did not report its background within ${timeoutMs}ms; assuming a ${DEFAULT_DARK ? 'dark' : 'light'} background.`);
      finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
    }, timeoutMs);
    timer.unref?.();
  });
}
