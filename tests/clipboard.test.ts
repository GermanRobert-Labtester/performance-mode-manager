import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OSC52_MAX_BASE64_BYTES,
  buildOsc52,
  clipboardPayload
} from '../branches/shared/ui/clipboard.js';

const decodePayload = (sequence: string | null): string => {
  assert.ok(sequence != null, 'expected an OSC 52 sequence, got null');
  // eslint-disable-next-line no-control-regex -- asserting on a real escape sequence
  const match = /^\x1b\]52;c;([A-Za-z0-9+/=]*)\x1b\\$/.exec(sequence);
  assert.ok(match, `not a well-formed OSC 52 sequence: ${JSON.stringify(sequence)}`);
  return Buffer.from(match[1], 'base64').toString('utf8');
};

test('buildOsc52 wraps base64 in the OSC 52 clipboard sequence', () => {
  const sequence = buildOsc52('hello');
  assert.equal(sequence, '\x1b]52;c;aGVsbG8=\x1b\\');
});

test('buildOsc52 round-trips the text through base64', () => {
  assert.equal(decodePayload(buildOsc52('cpu=95C at 14:23:07')), 'cpu=95C at 14:23:07');
});

test('buildOsc52 round-trips non-ASCII text as UTF-8', () => {
  const text = 'Rosé Pine — 95°C ✓ نص';
  assert.equal(decodePayload(buildOsc52(text)), text);
});

test('buildOsc52 uses the "c" selection so the system clipboard is targeted', () => {
  // 'c' is the CLIPBOARD selection; 'p' would be PRIMARY and would not survive a
  // normal Ctrl+V.
  assert.ok(buildOsc52('x')?.startsWith('\x1b]52;c;'));
});

test('buildOsc52 terminates with ST rather than BEL', () => {
  // Some terminals accept BEL, but ST (ESC backslash) is the portable choice and
  // is what tmux passthrough expects.
  assert.ok(buildOsc52('x')?.endsWith('\x1b\\'));
});

test('buildOsc52 returns null for empty input', () => {
  assert.equal(buildOsc52(''), null);
  assert.equal(buildOsc52(null), null);
  assert.equal(buildOsc52(undefined), null);
  assert.equal(buildOsc52(42), null);
});

test('buildOsc52 refuses an oversized payload rather than truncating it', () => {
  // A silently truncated clipboard is worse than a refused one: the user pastes
  // half a diagnostic into a bug report and never notices.
  const huge = 'x'.repeat(OSC52_MAX_BASE64_BYTES * 2);
  assert.equal(buildOsc52(huge), null);
});

test('buildOsc52 accepts a payload right at the size limit', () => {
  // base64 is 4 bytes per 3 input bytes; stay just inside the cap.
  const atLimit = 'x'.repeat(Math.floor(OSC52_MAX_BASE64_BYTES / 4) * 3);
  const sequence = buildOsc52(atLimit);
  assert.ok(sequence, 'a payload at the limit must be accepted');
  assert.equal(decodePayload(sequence), atLimit);
});

test('buildOsc52 strips control characters that would break out of the sequence', () => {
  // An embedded ST would end the OSC early and let the remainder execute as
  // terminal commands — this is the injection path that matters here.
  const sequence = buildOsc52('safe\x1b\\rm -rf /\x07evil');
  assert.ok(sequence);
  const decoded = decodePayload(sequence);
  assert.ok(!decoded.includes('\x1b'), 'ESC must not survive into the payload');
  assert.ok(!decoded.includes('\x07'), 'BEL must not survive into the payload');
});

test('buildOsc52 keeps newlines and tabs, which are legitimate clipboard content', () => {
  const decoded = decodePayload(buildOsc52('line one\nline two\tcolumn'));
  assert.equal(decoded, 'line one\nline two\tcolumn');
});

test('buildOsc52 encodes without Buffer, so the sandboxed renderer can call it', () => {
  // The Electron renderer runs with sandbox + contextIsolation and has no
  // Buffer. Only the TUI calls this today, but a bare Buffer reference would be
  // a trap for the first renderer caller, so prove the browser path works.
  const originalBuffer = globalThis.Buffer;
  // eslint-disable-next-line no-global-assign
  Reflect.deleteProperty(globalThis, 'Buffer');
  try {
    assert.equal(typeof globalThis.Buffer, 'undefined', 'Buffer should be hidden for this test');
    const sequence = buildOsc52('over ssh ✓');
    assert.ok(sequence, 'must still build a sequence without Buffer');
    // eslint-disable-next-line no-control-regex -- asserting on a real escape sequence
    const base64 = /^\x1b\]52;c;([A-Za-z0-9+/=]*)\x1b\\$/.exec(sequence)?.[1];
    // Decode with Buffer restored, to prove the btoa path produced valid base64.
    globalThis.Buffer = originalBuffer;
    assert.ok(base64 !== undefined, 'sequence must carry a base64 payload');
    assert.equal(Buffer.from(base64, 'base64').toString('utf8'), 'over ssh ✓');
  } finally {
    globalThis.Buffer = originalBuffer;
  }
});

test('clipboardPayload renders a labelled key/value row', () => {
  assert.equal(
    clipboardPayload({ label: 'CPU Temperature', value: '67°C' }),
    'CPU Temperature: 67°C'
  );
});

test('clipboardPayload renders a bare value when there is no label', () => {
  assert.equal(clipboardPayload({ value: 'firefox' }), 'firefox');
  assert.equal(clipboardPayload({ label: '', value: 'firefox' }), 'firefox');
});

test('clipboardPayload joins multiple fields one per line', () => {
  const text = clipboardPayload({
    label: 'Process',
    value: 'firefox',
    fields: [{ label: 'PID', value: 2847 }, { label: 'CPU', value: '12.5%' }]
  });
  assert.equal(text, 'Process: firefox\n  PID: 2847\n  CPU: 12.5%');
});

test('clipboardPayload survives missing or empty input', () => {
  assert.equal(clipboardPayload(null), '');
  assert.equal(clipboardPayload({}), '');
  assert.equal(clipboardPayload({ value: null }), '');
});
