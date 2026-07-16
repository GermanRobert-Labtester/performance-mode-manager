// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTerminalInput, hitTest } from '../branches/tui/monitor-input.js';

test('hitTest rejects invalid click coordinates and targets', () => {
  assert.equal(hitTest(null, { row: 1, col: 2 }), null);
  assert.equal(hitTest([{ row: 1, colStart: 0, colEnd: 5, action: 'ok' }], null), null);
  assert.equal(hitTest([{ row: 1, colStart: 0, colEnd: 5, action: 'ok' }], { row: NaN, col: 2 }), null);
});

test('hitTest returns the narrowest matching target', () => {
  const targets = [
    { row: 2, colStart: 0, colEnd: 20, action: 'wide' },
    { row: 2, colStart: 4, colEnd: 8, action: 'narrow' }
  ];
  assert.equal(hitTest(targets, { row: 2, col: 6 }), 'narrow');
});

test('terminal input rejects out-of-bounds mouse coordinates', () => {
  const input = createTerminalInput();
  const { clicks } = input.feed('\x1b[<0;2000;2000M');
  assert.equal(clicks.length, 0);
});

test('terminal input accepts valid SGR mouse and arrow keys', () => {
  const input = createTerminalInput();
  const mouse = input.feed('\x1b[<0;10;5M');
  assert.deepEqual(mouse.clicks, [{ col: 10, row: 5 }]);
  const arrows = input.feed('\x1b[A');
  assert.equal(arrows.keys[0]?.name, 'up');
});

test('terminal input reports Ctrl chords so the command palette can bind Ctrl+K', () => {
  const input = createTerminalInput();
  // Ctrl+K is 0x0b: the letter's position in the alphabet, as sent by the tty.
  const { keys } = input.feed('\x0b');
  assert.equal(keys.length, 1);
  assert.deepEqual(keys[0], { name: 'ctrl-k', str: '\x0b', ctrl: true });
});

test('terminal input keeps reporting ctrl-c under its established name', () => {
  // The monitor's existing quit path matches on this exact name.
  const input = createTerminalInput();
  const { keys } = input.feed('\x03');
  assert.equal(keys[0]?.name, 'ctrl-c');
  assert.equal(keys[0]?.ctrl, true);
});

test('terminal input does not mistake Enter or Tab for a Ctrl chord', () => {
  // CR is 0x0d, which would otherwise decode as ctrl-m, and Tab is 0x09
  // (ctrl-i). Both are ordinary keys and must keep their own identity.
  const input = createTerminalInput();
  assert.equal(input.feed('\r').keys[0]?.name, 'return');
  assert.equal(input.feed('\n').keys[0]?.name, 'return');
  assert.equal(input.feed('\t').keys[0]?.name, 'tab');
});

test('terminal input reports backspace so palette input can be edited', () => {
  const input = createTerminalInput();
  // Terminals send DEL (0x7f) for Backspace far more often than BS (0x08).
  assert.equal(input.feed('\x7f').keys[0]?.name, 'backspace');
  assert.equal(input.feed('\x08').keys[0]?.name, 'backspace');
});

test('terminal input reports a lone escape so overlays can be dismissed', () => {
  const input = createTerminalInput();
  assert.equal(input.feed('\x1b').keys[0]?.name, 'escape');
});

test('terminal input still passes ordinary printable keys through unchanged', () => {
  const input = createTerminalInput();
  const { keys } = input.feed('zq?');
  assert.deepEqual(keys.map(k => k.name), ['z', 'q', '?']);
});

test('terminal input drops unnamed control bytes rather than emitting junk keys', () => {
  const input = createTerminalInput();
  // NUL has no useful meaning here and must not surface as a key.
  const { keys } = input.feed('\x00');
  assert.equal(keys.length, 0);
});