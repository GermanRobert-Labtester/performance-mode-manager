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