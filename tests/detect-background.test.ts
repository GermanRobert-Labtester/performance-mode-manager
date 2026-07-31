// OSC 11 terminal-background detection for the TUI.
//
// The parser carries the trap worth testing hardest: xterm answers OSC 11
// with *16-bit* channels ("rgb:1b1b/1d1d/1e1e"), so reading the first two
// hex digits of each channel as an 8-bit value is wrong by a factor of 257
// and silently reports the wrong brightness.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import {
  parseOsc11Response,
  queryTerminalBackground,
  DEFAULT_DARK,
  type TerminalInput,
  type TerminalOutput,
} from '../branches/tui/detect-background.js';

// --- Response parsing ------------------------------------------------------

test('parses the 16-bit rgb reply xterm actually sends', () => {
  const parsed = parseOsc11Response('\x1b]11;rgb:1b1b/1d1d/1e1e\x1b\\');
  assert.deepEqual(parsed, { hex: '#1b1d1e', dark: true });
});

test('16-bit white is white, not black', () => {
  // The factor-of-257 bug shows up here: naive parsing of "ffff" as 0xffff
  // and then clamping, or taking the wrong two digits, flips the verdict.
  const parsed = parseOsc11Response('\x1b]11;rgb:ffff/ffff/ffff\x1b\\');
  assert.deepEqual(parsed, { hex: '#ffffff', dark: false });
});

test('16-bit black is black', () => {
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:0000/0000/0000\x1b\\'), { hex: '#000000', dark: true });
});

test('parses the 8-bit rgb form', () => {
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:00/00/00\x1b\\'), { hex: '#000000', dark: true });
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:ff/ff/ff\x1b\\'), { hex: '#ffffff', dark: false });
});

test('parses 4-bit and 12-bit rgb forms', () => {
  // Channel width is whatever the terminal chose; scale by the width found
  // rather than assuming one.
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:f/f/f\x1b\\'), { hex: '#ffffff', dark: false });
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:fff/fff/fff\x1b\\'), { hex: '#ffffff', dark: false });
});

test('accepts a BEL terminator instead of ST', () => {
  // Terminals disagree about how to end the reply; both are legal.
  assert.deepEqual(parseOsc11Response('\x1b]11;rgb:ffff/ffff/ffff\x07'), { hex: '#ffffff', dark: false });
});

test('accepts a #rrggbb reply', () => {
  assert.deepEqual(parseOsc11Response('\x1b]11;#1b1d1e\x1b\\'), { hex: '#1b1d1e', dark: true });
});

test('tolerates the reply arriving with surrounding noise', () => {
  // Keystrokes typed before the answer land in the same buffer.
  assert.deepEqual(parseOsc11Response('q\x1b]11;rgb:0000/0000/0000\x1b\\junk'), { hex: '#000000', dark: true });
});

test('returns null for garbage rather than throwing', () => {
  for (const bad of ['', 'hello', '\x1b]11;\x1b\\', '\x1b]11;rgb:zz/zz/zz\x1b\\', '\x1b]11;rgb:00/00\x1b\\', '\x1b]10;rgb:00/00/00\x1b\\', null, undefined, 42]) {
    assert.equal(parseOsc11Response(bad), null, `${JSON.stringify(bad)} must parse to null`);
  }
});

test('the dark verdict tracks perceived luminance, not the raw average', () => {
  // Pure green is the classic case: a flat mean calls it dark, but a green
  // background is bright to look at and needs the light palette.
  assert.equal(parseOsc11Response('\x1b]11;rgb:0000/ffff/0000\x1b\\')?.dark, false);
  assert.equal(parseOsc11Response('\x1b]11;rgb:0000/0000/ffff\x1b\\')?.dark, true);
});

// --- Querying --------------------------------------------------------------

// Models Node's three-state `readableFlowing`, not just a boolean "paused".
// The distinction is the whole point: a fresh process.stdin has
// readableFlowing === null and isPaused() === false, so treating isPaused()
// as "was it flowing?" leaves stdin running and hangs the process.
//
// `flowing`: null = never consumed (a fresh process.stdin), false =
// explicitly paused, true = already being read.
interface FakeTerminalInput extends TerminalInput {
  isTTY: boolean;
  isRaw: boolean;
  readableFlowing: boolean | null;
  emit(event: string, ...args: unknown[]): boolean;
  listenerCount(event: string): number;
}

function fakeStdin({ isTTY = true, flowing = null }: {
  isTTY?: boolean;
  flowing?: boolean | null;
} = {}): FakeTerminalInput {
  const stdin = Object.assign(new EventEmitter(), {
    isTTY,
    isRaw: false,
    readableFlowing: flowing,
    setRawMode(raw: boolean): void { stdin.isRaw = raw; },
    resume(): void { stdin.readableFlowing = true; },
    pause(): void { stdin.readableFlowing = false; },
    isPaused(): boolean { return stdin.readableFlowing === false; },
    setEncoding(): void {},
  });
  return stdin;
}

interface FakeTerminalOutput extends TerminalOutput {
  isTTY: boolean;
  written: string[];
}

function fakeStdout(): FakeTerminalOutput {
  return {
    isTTY: true,
    written: [],
    write(chunk: string): boolean { this.written.push(chunk); return true; },
  };
}

test('a terminal that answers reports its real background', async () => {
  const stdin = fakeStdin();
  const stdout = fakeStdout();
  const pending = queryTerminalBackground({ stdin, stdout, timeoutMs: 200 });
  setTimeout(() => stdin.emit('data', '\x1b]11;rgb:ffff/ffff/ffff\x1b\\'), 5);

  const result = await pending;
  assert.equal(result.dark, false);
  assert.equal(result.hex, '#ffffff');
  assert.equal(result.source, 'osc11');
  assert.ok(stdout.written.join('').includes('\x1b]11;?'), 'must actually send the OSC 11 query');
});

test('a terminal that never answers falls back to dark without hanging', async () => {
  const stdin = fakeStdin();
  const started = Date.now();
  // Most terminals simply never reply, and plenty of SSH sessions reply
  // late. Blocking startup on either is not acceptable.
  const result = await queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 60 });
  assert.equal(result.dark, DEFAULT_DARK);
  assert.equal(result.source, 'timeout');
  assert.ok(Date.now() - started < 1000, 'the query must not block startup');
});

test('the timeout is reported so it can be logged as a notice', async () => {
  const notices: string[] = [];
  const result = await queryTerminalBackground({
    stdin: fakeStdin(), stdout: fakeStdout(), timeoutMs: 30, logNotice: msg => notices.push(msg)
  });
  assert.equal(result.source, 'timeout');
  assert.equal(notices.length, 1, 'a silent fallback leaves the user with no explanation for the theme');
  assert.match(notices[0], /background/i);
});

test('a piped stdin is skipped entirely', async () => {
  const stdout = fakeStdout();
  // `echo q | tui` has no terminal to ask, and writing the query would dump
  // an escape sequence into whatever is reading our output.
  const result = await queryTerminalBackground({ stdin: fakeStdin({ isTTY: false }), stdout, timeoutMs: 60 });
  assert.equal(result.source, 'not-a-tty');
  assert.equal(result.dark, DEFAULT_DARK);
  assert.deepEqual(stdout.written, [], 'nothing may be written when there is no TTY');
});

test('an unparseable answer falls back rather than trusting it', async () => {
  const stdin = fakeStdin();
  const pending = queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 80 });
  setTimeout(() => stdin.emit('data', 'not an osc reply'), 5);
  const result = await pending;
  assert.equal(result.dark, DEFAULT_DARK);
  assert.equal(result.source, 'timeout');
});

test('a reply split across chunks is reassembled', async () => {
  const stdin = fakeStdin();
  const pending = queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 200 });
  // Nothing guarantees the reply arrives in one read.
  setTimeout(() => stdin.emit('data', '\x1b]11;rgb:ffff/'), 5);
  setTimeout(() => stdin.emit('data', 'ffff/ffff\x1b\\'), 15);
  const result = await pending;
  assert.equal(result.hex, '#ffffff');
  assert.equal(result.source, 'osc11');
});

test('the query restores stdin to how it found it', async () => {
  const stdin = fakeStdin();
  stdin.setRawMode(false);
  const pending = queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 60 });
  setTimeout(() => stdin.emit('data', '\x1b]11;rgb:0000/0000/0000\x1b\\'), 5);
  await pending;
  // Leaving raw mode on would break the readline prompt that follows.
  assert.equal(stdin.isRaw, false, 'raw mode must be restored');
  assert.equal(stdin.listenerCount('data'), 0, 'the probe listener must be removed');
});

test('the listener is removed on the timeout path too', async () => {
  const stdin = fakeStdin();
  await queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 30 });
  assert.equal(stdin.listenerCount('data'), 0);
  assert.equal(stdin.isRaw, false);
});

test('a fresh stdin is left paused, so the probe cannot hang the process', async () => {
  // The regression that mattered: a fresh process.stdin reports
  // isPaused() === false while readableFlowing is still null. Resuming it to
  // read the reply and not pausing it back keeps the event loop alive, and a
  // caller that is otherwise finished never exits. Seen for real on a pty.
  const stdin = fakeStdin({ flowing: null });
  const pending = queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 200 });
  setTimeout(() => stdin.emit('data', '\x1b]11;rgb:0000/0000/0000\x1b\\'), 5);
  await pending;
  assert.equal(stdin.readableFlowing, false, 'a stdin nobody was reading must not be left flowing');
});

test('a fresh stdin is left paused on the timeout path too', async () => {
  // The timeout path is the common one — most terminals never answer.
  const stdin = fakeStdin({ flowing: null });
  await queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 30 });
  assert.equal(stdin.readableFlowing, false);
});

test('an explicitly paused stdin is left paused', async () => {
  const stdin = fakeStdin({ flowing: false });
  await queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 30 });
  assert.equal(stdin.readableFlowing, false);
});

test('an already-flowing stdin is left flowing', async () => {
  // The TUI resumes stdin for readline; the probe must not pause it out from
  // under whatever is already reading.
  const stdin = fakeStdin({ flowing: true });
  await queryTerminalBackground({ stdin, stdout: fakeStdout(), timeoutMs: 30 });
  assert.equal(stdin.readableFlowing, true, 'a stdin that was already flowing must stay flowing');
});
