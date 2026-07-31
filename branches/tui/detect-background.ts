// Asks the terminal what colour its background is (OSC 11), so the TUI can
// default to a readable palette instead of assuming dark.
// Fully typed pure-ish module.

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
  stdin?: TerminalInput;
  stdout?: TerminalOutput;
  timeoutMs?: number;
  logNotice?: (message: string) => void;
}

/** Minimal terminal input contract used by OSC 11 probing and its test doubles. */
export interface TerminalInput {
  readonly isTTY?: boolean;
  isRaw?: boolean;
  readonly readableFlowing: boolean | null;
  setRawMode(raw: boolean): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: 'data', listener: (chunk: string | Buffer) => void): unknown;
  removeListener(event: 'data', listener: (chunk: string | Buffer) => void): unknown;
}

/** Minimal terminal output contract; OSC probing only writes one query string. */
export interface TerminalOutput {
  write(chunk: string): unknown;
}

function channelTo8Bit(raw: string): number {
  const max = (16 ** raw.length) - 1;
  return Math.round((parseInt(raw, 16) / max) * 255);
}

const toHex = (value: number): string => value.toString(16).padStart(2, '0');

function parseRgbChannels(text: string): { r: number; g: number; b: number } | null {
  const rgb = OSC11_RGB.exec(text);
  if (rgb) {
    const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(channelTo8Bit);
    return { r, g, b };
  }
  const hex = OSC11_HEX.exec(text);
  if (!hex) return null;
  const digits = hex[1];
  return {
    r: parseInt(digits.slice(0, 2), 16),
    g: parseInt(digits.slice(2, 4), 16),
    b: parseInt(digits.slice(4, 6), 16),
  };
}

export function parseOsc11Response(text: unknown): ParsedBackground | null {
  if (typeof text !== 'string' || text === '') return null;
  const channels = parseRgbChannels(text);
  if (!channels) return null;
  const { r, g, b } = channels;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return {
    hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
    dark: luminance < DARK_LUMINANCE_THRESHOLD,
  };
}

type ProbeState = {
  buffer: string;
  settled: boolean;
  timer: NodeJS.Timeout | null;
  wasRaw: boolean;
  wasFlowing: boolean;
};

function createFinish(
  stdin: TerminalInput,
  state: ProbeState,
  resolve: (result: BackgroundQueryResult) => void,
  onData: (chunk: string | Buffer) => void,
) {
  return (result: BackgroundQueryResult) => {
    if (state.settled) return;
    state.settled = true;
    if (state.timer) clearTimeout(state.timer);
    stdin.removeListener('data', onData);
    try {
      if (stdin.isTTY) stdin.setRawMode(state.wasRaw);
    } catch {
      // stdin can close under us during shutdown
    }
    if (!state.wasFlowing) stdin.pause();
    resolve(result);
  };
}

function startProbe(
  stdin: TerminalInput,
  stdout: TerminalOutput,
  timeoutMs: number,
  logNotice: (message: string) => void,
  resolve: (result: BackgroundQueryResult) => void,
): void {
  const state: ProbeState = {
    buffer: '',
    settled: false,
    timer: null,
    wasRaw: stdin.isRaw === true,
    wasFlowing: stdin.readableFlowing === true,
  };

  let finish: (result: BackgroundQueryResult) => void = () => {};

  function onData(chunk: string | Buffer) {
    state.buffer += String(chunk);
    const parsed = parseOsc11Response(state.buffer);
    if (parsed) finish({ ...parsed, source: 'osc11' });
  }

  finish = createFinish(stdin, state, resolve, onData);

  try {
    if (!state.wasRaw) stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    stdout.write('\x1b]11;?\x07');
  } catch {
    finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
    return;
  }

  state.timer = setTimeout(() => {
    logNotice(
      `Terminal did not report its background within ${timeoutMs}ms; assuming a ${DEFAULT_DARK ? 'dark' : 'light'} background.`,
    );
    finish({ dark: DEFAULT_DARK, hex: null, source: 'timeout' });
  }, timeoutMs);
  state.timer.unref?.();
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
    startProbe(stdin, stdout, timeoutMs, logNotice, resolve);
  });
}
