// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { paletteResults, mergeSearchGroups, renderHints, renderHelpOverlay } from '../branches/tui/command-palette.js';
import { resolveBindings } from '../branches/shared/ui/keybindings.js';
import { ACTIONS } from '../branches/shared/ui/action-registry.js';
import { buildThemes } from '../branches/tui/themes.js';

test('paletteResults empty query preserves menu scope actions', () => {
  const rows = paletteResults('menu', '');
  assert.ok(rows.length > 0);
  assert.ok(rows.every(row => row.item));
});

test('paletteResults no match still returns structure', () => {
  const rows = paletteResults('global', 'zzzzzzznotfound12345');
  assert.ok(Array.isArray(rows));
});

test('mergeSearchGroups keeps actions ahead of live rows', () => {
  const merged = mergeSearchGroups(
    [{ item: { id: 'nav.services' }, score: 1 }],
    [{ category: 'Journal', results: [{ title: 'kernel oops', score: 99 }] }],
  );
  assert.equal(merged[0].item.id, 'nav.services');
});

test('renderHints handles empty scope gracefully', () => {
  const theme = buildThemes('truecolor').dark;
  const { bindings } = resolveBindings(null, ACTIONS);
  const hints = renderHints('nonexistent-scope-xyz', theme, bindings, 5);
  assert.equal(hints.length, 0);
});

test('renderHelpOverlay returns categories for global scope', () => {
  const theme = buildThemes('truecolor').dark;
  const { bindings } = resolveBindings(null, ACTIONS);
  const overlay = renderHelpOverlay('global', theme, bindings);
  assert.ok(overlay.length > 0);
});