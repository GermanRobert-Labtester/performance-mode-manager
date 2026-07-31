// OSC 52 clipboard support.
//
// OSC 52 asks the *terminal emulator* to set the clipboard, rather than the
// process doing it locally. That indirection is the whole point: it is what
// makes yank work over SSH, where the app has no access to the user's X11 or
// Wayland clipboard at all. The bytes travel back over the same TTY the UI is
// already drawing to, and the local terminal performs the copy.
//
//   ESC ] 52 ; c ; <base64> ESC \
//        |    |   |          |
//        |    |   |          ST (string terminator)
//        |    |   base64 of the UTF-8 text
//        |    'c' = CLIPBOARD selection (what Ctrl+V pastes)
//        OSC 52
//
// This module only builds the string. It does not write to stdout, so it is
// testable without a TTY and the caller keeps control of when bytes are emitted.

/**
 * Cap on the base64 payload. Terminals silently drop very long OSC 52 sequences
 * (xterm's default limit is far lower still), and an unbounded one is a
 * denial-of-service against the user's own terminal. 100KB of base64 is ~74KB of
 * text — far more than any row, report section or log line we yank.
 */
export const OSC52_MAX_BASE64_BYTES = 100_000;

const OSC52_PREFIX = '\x1b]52;c;';
const ST = '\x1b\\';

// Tab, newline and carriage return are legitimate clipboard content and survive.
const KEEP_CONTROL = new Set(['\t', '\n', '\r']);

// Every other C0/C1 control character is stripped. This is a correctness AND a
// safety measure: an embedded ESC would terminate the OSC early and let the rest
// of the payload be interpreted by the terminal as commands. Written as a
// code-point test rather than a regex literal so no raw control bytes have to
// live in this source file.
function stripControlChars(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0);
    const isControl = code !== undefined && (code <= 0x1f || (code >= 0x7f && code <= 0x9f));
    if (!isControl || KEEP_CONTROL.has(char)) out += char;
  }
  return out;
}

// This module is imported by the sandboxed Electron renderer, where `Buffer`
// does not exist (contextIsolation + sandbox + nodeIntegration:false). Only the
// TUI actually calls buildOsc52, but a bare Buffer reference here would be a
// trap waiting for the first renderer caller, so encode portably instead.
// TextEncoder is a standard global in both Node and the browser.
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Build the OSC 52 sequence that copies `text` to the system clipboard.
 *
 * @returns {string | null} `null` when there is nothing to copy, or when the
 *   payload exceeds the cap. Oversized input is refused rather than truncated:
 *   a silently half-copied diagnostic is worse than a refused one, because the
 *   user pastes it into a bug report and never notices.
 */
export function buildOsc52(text: unknown): string | null {
  if (typeof text !== 'string' || text === '') return null;

  const safe = stripControlChars(text);
  if (safe === '') return null;

  const base64 = toBase64(safe);
  if (base64.length > OSC52_MAX_BASE64_BYTES) return null;

  return `${OSC52_PREFIX}${base64}${ST}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const renderField = (field: unknown): string | null => {
  if (!isRecord(field)) return null;
  const label = typeof field.label === 'string' ? field.label.trim() : '';
  const value = field.value;
  if (value == null || value === '') return null;
  return label ? `${label}: ${value}` : String(value);
};

/**
 * Render a selected item into the plain text a user actually wants on their
 * clipboard — the shape that pastes usefully into a bug report or forum post.
 *
 * @param {{ label?: string, value?: unknown, fields?: {label?: string, value?: unknown}[] }} item
 * @returns {string} '' when there is nothing renderable.
 */
export function clipboardPayload(item: unknown): string {
  if (!isRecord(item)) return '';

  const head = renderField(item);
  if (!head) return '';

  const lines = [head];
  const fields = Array.isArray(item.fields) ? item.fields : [];
  for (const field of fields) {
    const rendered = renderField(field);
    if (rendered) lines.push(`  ${rendered}`);
  }
  return lines.join('\n');
}
