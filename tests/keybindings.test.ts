// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseKeySpec,
  formatKeySpec,
  keySpecEquals,
  resolveBindings,
  matchBinding
} from '../branches/shared/ui/keybindings.js';
import { ACTIONS } from '../branches/shared/ui/action-registry.js';

// --- parseKeySpec ------------------------------------------------------------

test('parseKeySpec reads a bare character', () => {
  assert.deepEqual(parseKeySpec('m'), { key: 'm', ctrl: false, shift: false, alt: false });
});

test('parseKeySpec reads modifiers in any order and any case', () => {
  const expected = { key: 'k', ctrl: true, shift: false, alt: false };
  assert.deepEqual(parseKeySpec('Ctrl+K'), expected);
  assert.deepEqual(parseKeySpec('ctrl+k'), expected);
  assert.deepEqual(parseKeySpec('CTRL+k'), expected);
});

test('parseKeySpec keeps shift-distinguished letters distinct', () => {
  // 'G' (jump to bottom) and 'g' (jump to top) are different actions in vim
  // vocabulary, so case must survive parsing.
  assert.deepEqual(parseKeySpec('G'), { key: 'G', ctrl: false, shift: false, alt: false });
  assert.notDeepEqual(parseKeySpec('G'), parseKeySpec('g'));
});

test('parseKeySpec handles multiple modifiers', () => {
  assert.deepEqual(parseKeySpec('Ctrl+Alt+p'), { key: 'p', ctrl: true, shift: false, alt: true });
  assert.deepEqual(parseKeySpec('Shift+Alt+z'), { key: 'z', ctrl: false, shift: true, alt: true });
});

test('parseKeySpec accepts punctuation keys the app actually binds', () => {
  assert.equal(parseKeySpec('?')?.key, '?');
  assert.equal(parseKeySpec('/')?.key, '/');
  assert.equal(parseKeySpec(':')?.key, ':');
});

test('parseKeySpec rejects malformed specs instead of guessing', () => {
  assert.equal(parseKeySpec('Ctrl-K'), null, 'dash separator is not the format');
  assert.equal(parseKeySpec('Meta+k'), null, 'unknown modifier');
  assert.equal(parseKeySpec('ctrl+'), null, 'missing key');
  assert.equal(parseKeySpec('abc'), null, 'multi-character key');
  assert.equal(parseKeySpec(''), null);
  assert.equal(parseKeySpec(null), null);
  assert.equal(parseKeySpec(42), null);
  assert.equal(parseKeySpec('Ctrl+Ctrl+k'), null, 'duplicate modifier');
});

test('formatKeySpec round-trips a parsed spec back to canonical text', () => {
  assert.equal(formatKeySpec(parseKeySpec('ctrl+k')), 'Ctrl+K');
  assert.equal(formatKeySpec(parseKeySpec('m')), 'm');
  assert.equal(formatKeySpec(parseKeySpec('Ctrl+Alt+p')), 'Ctrl+Alt+P');
  assert.equal(formatKeySpec(null), '');
});

test('keySpecEquals compares by value, not identity', () => {
  assert.ok(keySpecEquals(parseKeySpec('Ctrl+K'), parseKeySpec('ctrl+k')));
  assert.ok(!keySpecEquals(parseKeySpec('Ctrl+K'), parseKeySpec('k')));
  assert.ok(!keySpecEquals(parseKeySpec('g'), parseKeySpec('G')));
  assert.ok(!keySpecEquals(null, parseKeySpec('k')));
});

// --- resolveBindings ---------------------------------------------------------

test('resolveBindings falls back to defaults when there is no user config', () => {
  const { bindings, warnings } = resolveBindings(null, ACTIONS);
  assert.deepEqual(warnings, []);
  assert.equal(formatKeySpec(bindings.get('monitor.open')), 'm');
  assert.equal(formatKeySpec(bindings.get('palette.open')), 'Ctrl+K');
});

test('resolveBindings binds every action that has a default key', () => {
  const { bindings } = resolveBindings({}, ACTIONS);
  for (const action of ACTIONS) {
    if (!action.defaultKey) continue;
    assert.ok(bindings.has(action.id), `${action.id} was not bound`);
  }
});

test('resolveBindings applies a valid user override', () => {
  const { bindings, warnings } = resolveBindings({ 'monitor.open': 'Ctrl+M' }, ACTIONS);
  assert.deepEqual(warnings, []);
  assert.equal(formatKeySpec(bindings.get('monitor.open')), 'Ctrl+M');
});

test('resolveBindings warns and keeps the default for an unknown action id', () => {
  const { bindings, warnings } = resolveBindings({ 'not.a.real.action': 'z' }, ACTIONS);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /not\.a\.real\.action/);
  assert.match(warnings[0], /unknown/i);
  assert.equal(bindings.has('not.a.real.action'), false);
});

test('resolveBindings warns and keeps the default for a malformed key spec', () => {
  const { bindings, warnings } = resolveBindings({ 'monitor.open': 'Ctrl-M' }, ACTIONS);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /monitor\.open/);
  assert.equal(formatKeySpec(bindings.get('monitor.open')), 'm', 'must fall back to the default');
});

test('resolveBindings detects a conflict within a scope and keeps the first binding', () => {
  // Rebinding Diagnostics onto the Monitor key is a real collision: both are
  // reachable from the menu.
  const { bindings, warnings } = resolveBindings({ 'nav.diagnostics': 'm' }, ACTIONS);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /conflict/i);
  assert.match(warnings[0], /nav\.diagnostics/);
  assert.equal(formatKeySpec(bindings.get('monitor.open')), 'm', 'incumbent keeps the key');
  assert.equal(formatKeySpec(bindings.get('nav.diagnostics')), 'g', 'loser falls back to its default');
});

test('resolveBindings allows the same key in two different scopes', () => {
  // 'g' is Diagnostics at the menu and jump-to-top in a list. Not a conflict.
  const { warnings } = resolveBindings({}, ACTIONS);
  assert.deepEqual(warnings, [], 'the shipped defaults must not self-conflict');
});

test('resolveBindings treats a global action as conflicting with every scope', () => {
  // Ctrl+K is global; rebinding a menu action onto it collides everywhere.
  const { warnings } = resolveBindings({ 'nav.services': 'Ctrl+K' }, ACTIONS);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /conflict/i);
});

test('resolveBindings lets a user swap two keys without a false conflict', () => {
  const { bindings, warnings } = resolveBindings(
    { 'monitor.open': 'g', 'nav.diagnostics': 'm' },
    ACTIONS
  );
  assert.deepEqual(warnings, [], `unexpected warnings: ${warnings.join('; ')}`);
  assert.equal(formatKeySpec(bindings.get('monitor.open')), 'g');
  assert.equal(formatKeySpec(bindings.get('nav.diagnostics')), 'm');
});

test('resolveBindings ignores non-string override values', () => {
  const { warnings } = resolveBindings({ 'monitor.open': 42 }, ACTIONS);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /monitor\.open/);
});

test('resolveBindings survives a non-object config without throwing', () => {
  for (const bad of ['a string', 42, [], true]) {
    const { bindings, warnings } = resolveBindings(bad, ACTIONS);
    assert.ok(bindings.size > 0, 'must still produce default bindings');
    assert.ok(Array.isArray(warnings));
  }
});

test('resolveBindings never throws on a hostile config', () => {
  const hostile = { __proto__: { evil: true }, 'monitor.open': { toString: () => 'm' } };
  assert.doesNotThrow(() => resolveBindings(hostile, ACTIONS));
});

// --- matchBinding ------------------------------------------------------------

test('matchBinding resolves a pressed key to an action id within a scope', () => {
  const { bindings } = resolveBindings(null, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('m'), 'menu', 'tui', bindings, ACTIONS), 'monitor.open');
  assert.equal(matchBinding(parseKeySpec('Ctrl+K'), 'menu', 'tui', bindings, ACTIONS), 'palette.open');
});

test('matchBinding respects scope so list keys do not fire at the menu', () => {
  const { bindings } = resolveBindings(null, ACTIONS);
  // 'j' is PSI at the menu but move-down in a list.
  assert.equal(matchBinding(parseKeySpec('j'), 'menu', 'tui', bindings, ACTIONS), 'nav.psi');
  assert.equal(matchBinding(parseKeySpec('j'), 'list', 'tui', bindings, ACTIONS), 'list.down');
});

test('matchBinding honours a user override', () => {
  const { bindings } = resolveBindings({ 'monitor.open': 'Ctrl+M' }, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('Ctrl+M'), 'menu', 'tui', bindings, ACTIONS), 'monitor.open');
  assert.equal(matchBinding(parseKeySpec('m'), 'menu', 'tui', bindings, ACTIONS), null);
});

test('matchBinding resolves aliases', () => {
  const { bindings } = resolveBindings(null, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('0'), 'menu', 'tui', bindings, ACTIONS), 'app.quit');
});

test('matchBinding returns null for an unbound key', () => {
  const { bindings } = resolveBindings(null, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('z'), 'menu', 'tui', bindings, ACTIONS), null);
  assert.equal(matchBinding(null, 'menu', 'tui', bindings, ACTIONS), null);
});
