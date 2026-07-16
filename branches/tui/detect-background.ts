// Asks the terminal what colour its background is (OSC 11), so the TUI can
// default to a readable palette instead of assuming dark.
// Fully typed pure-ish module (nocheck disabled).

export const DEFAULT_DARK = true;
const DEFAULT_TIMEOUT_MS = 100;
const DARK_LUMINANCE_THRESHOLD = 128;

// eslint-disable-next-line no-control-regex -- ESC/BEL are the OSC framing
const OSC11_RGB = /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\x1b\\|\x07|$)/i;
// eslint-disable-next-line no-control-regex -- ESC/BEL are the OSC framing
const OSC11_HEX = /\x1b\]11;#([0-9a-f]{6})(?:\x1b\\|\x07|$)/i;

export type BackgroundSource = 'osc11' | 'timeout' | 'not-a-tty';

export interface ParsedBackground {
  hex: string;
  dark: boolean;
}

export interface BackgroundQueryResult {
  dark: boolean;
  hex: string | null;
  source: BackgroundSource;
}

export interface QueryBackgroundOptions {
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  timeoutMs?: number;
  logNotice?: (message: string) => void;
}

function channelTo8Bit(raw: string): number {
  const max = (16 ** raw.length) - 1;
  return Math.round((parseInt(raw, 16) / max) * 255);
}

const toHex = (value: number): string => value.toString(16).padStart(2, '0');

export function parseOsc11Response(text: unknown): ParsedBackground | null {
  if (typeof text !== 'string' || text === '') return null;

  let r: number;
  let g: number;
  let b: number;
  const rgb = OSC11_RGB.exec(text);
  if (rgb) {
    const [rVal, gVal, bVal] = [rgb[1], rgb[2], rgb[3]].map(channelTo8Bit);
    r = rVal;
    g = gVal;
    b = bVal;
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
    dark: luminance < DARK_LUMINANCE_THRESHOLD,
  };
}

export function queryTerminalBackground({
  stdin = process.stdin,
  stdout = process.stdout,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  logNotice = () => {},
}: QueryBackgroundOptions = {}): Promise<BackgroundQueryResult> {
  if (!stdin.isTTY) {
    return Promise.resolve({ dark: DEFAULT_DARK, hex: null, source: 'not-a-tty' });
  }

  return new Promise((resolve) => {
    const wasRaw = stdin.isRaw === true;
    const wasFlowing = stdin.readableFlowing === true;
    let buffer = '';
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const finish = (result: BackgroundQueryResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      stdin.removeListener('data', onData);
      try {
        if (stdin.isTTY) stdin.setRawMode(wasRaw);
      } catch {
        // stdin can close under us during shutdown
      }
      if (!wasFlowing) stdin.pause();
      resolve(result);
    };

    function onData(chunk: string | Buffer) {
      buffer += String(chunk);
      const parsed = parseOsc11Response(buffer);
      if (parsed) finish({ ...parsed, source: 'osc11' });
    }

    try {
      if (!wasRaw) stdin.setRawMode(true);
      stdin.resume();
      stdin.on('data', onData);
      stdout.write('\x1b]11;?\x07');
    } catch {
      finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
      return;
    }

    timer = setTimeout(() => {
      logNotice(
        `Terminal did not report its background within ${timeoutMs}ms; assuming a ${DEFAULT_DARK ? 'dark' : 'light'} background.`,
      );
      finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
    }, timeoutMs);
    timer.unref?.();
  });
}
