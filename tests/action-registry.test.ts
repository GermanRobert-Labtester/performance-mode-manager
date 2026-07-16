// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIONS,
  SCOPES,
  SURFACES,
  allActions,
  actionById,
  actionsForScope,
  hintsForScope,
  actionsForSurface
} from '../branches/shared/ui/action-registry.js';

test('every action carries the fields the palette, help and hints all need', () => {
  for (const action of ACTIONS) {
    assert.equal(typeof action.id, 'string', `id missing on ${JSON.stringify(action)}`);
    assert.ok(action.id.includes('.'), `id "${action.id}" should be namespaced`);
    assert.ok(action.title?.length > 0, `title missing on ${action.id}`);
    assert.ok(action.description?.length > 0, `description missing on ${action.id}`);
    assert.ok(action.category?.length > 0, `category missing on ${action.id}`);
    assert.ok(SCOPES.includes(action.scope), `bad scope on ${action.id}: ${action.scope}`);
    assert.ok(Array.isArray(action.surfaces) && action.surfaces.length > 0, `surfaces missing on ${action.id}`);
    for (const surface of action.surfaces) {
      assert.ok(SURFACES.includes(surface), `bad surface on ${action.id}: ${surface}`);
    }
    assert.equal(typeof action.priority, 'number', `priority missing on ${action.id}`);
  }
});

test('action ids are unique', () => {
  const ids = ACTIONS.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate action id found');
});

test('the registry is frozen so no consumer can mutate shared state', () => {
  assert.ok(Object.isFrozen(ACTIONS));
  assert.throws(() => { ACTIONS.push({}); });
  for (const action of ACTIONS) assert.ok(Object.isFrozen(action), `${action.id} not frozen`);
});

test('allActions returns a defensive copy', () => {
  const first = allActions();
  first.push({ id: 'bogus.action' });
  assert.equal(allActions().length, ACTIONS.length);
});

test('actionById finds a known action and returns undefined otherwise', () => {
  assert.equal(actionById('monitor.open')?.title, 'System Monitor');
  assert.equal(actionById('does.not.exist'), undefined);
  assert.equal(actionById(null), undefined);
});

test('the TUI menu keeps every shortcut the pre-registry menu handled', () => {
  // These are the keys tui-app.js handleMenuChoice() switched on before the
  // registry existed. Losing one is a silent regression for muscle memory.
  const legacyKeys = ['6', '7', '8', '9', 'm', 'g', 'p', 'i', 'v', 'y', 'f', 'u', 'k', 's', 'h', 'b', 'j', 't', 'd', 'l', 'a', 'r', 'q'];
  const menuKeys = new Set(
    actionsForScope('menu', 'tui').map(a => a.defaultKey)
  );
  for (const key of legacyKeys) {
    assert.ok(menuKeys.has(key), `menu scope lost the "${key}" shortcut`);
  }
});

test('actionsForScope filters by scope and surface together', () => {
  const menuTui = actionsForScope('menu', 'tui');
  assert.ok(menuTui.length > 0);
  for (const action of menuTui) {
    assert.ok(action.scope === 'menu' || action.scope === 'global');
    assert.ok(action.surfaces.includes('tui'));
  }
});

test('actionsForScope includes global actions in every scope', () => {
  const paletteAction = actionById('palette.open');
  assert.equal(paletteAction.scope, 'global');
  for (const scope of SCOPES) {
    if (scope === 'global') continue;
    const ids = actionsForScope(scope, 'tui').map(a => a.id);
    assert.ok(ids.includes('palette.open'), `global action missing from "${scope}"`);
  }
});

test('actionsForScope returns an empty array for an unknown scope or surface', () => {
  assert.deepEqual(actionsForScope('nope', 'tui'), []);
  assert.deepEqual(actionsForScope('menu', 'nope'), []);
});

test('actionsForSurface excludes actions the surface does not implement', () => {
  const guiIds = actionsForSurface('gui').map(a => a.id);
  const tuiIds = actionsForSurface('tui').map(a => a.id);
  // Yank-over-SSH is a terminal concern; the GUI has its own clipboard action.
  assert.ok(tuiIds.includes('clipboard.yank'));
  assert.ok(!guiIds.includes('clipboard.yank'));
});

test('hintsForScope returns the highest-priority actions first', () => {
  const hints = hintsForScope('menu', 'tui', 4);
  assert.equal(hints.length, 4);
  for (let i = 1; i < hints.length; i++) {
    assert.ok(hints[i - 1].priority >= hints[i].priority, 'hints not sorted by descending priority');
  }
});

test('hintsForScope respects the limit and never exceeds the available actions', () => {
  assert.equal(hintsForScope('menu', 'tui', 3).length, 3);
  assert.ok(hintsForScope('menu', 'tui', 1000).length <= actionsForScope('menu', 'tui').length);
  assert.deepEqual(hintsForScope('menu', 'tui', 0), []);
  assert.deepEqual(hintsForScope('menu', 'tui', -1), []);
});

test('hintsForScope only offers actions that have a key to press', () => {
  for (const hint of hintsForScope('menu', 'tui', 10)) {
    assert.ok(hint.defaultKey, `${hint.id} appears as a hint but has no key`);
  }
});

test('every action with a default key parses as a valid key spec', () => {
  // Guards against a typo like "Ctrl-K" or "ctl+k" reaching the config layer.
  for (const action of ACTIONS) {
    if (!action.defaultKey) continue;
    assert.match(
      action.defaultKey,
      /^(Ctrl\+)?(Shift\+)?(Alt\+)?[A-Za-z0-9?:/]$/,
      `${action.id} has an unparseable defaultKey: ${action.defaultKey}`
    );
  }
});

test('no two actions reachable from the same scope claim the same key', () => {
  // Checked against actionsForScope rather than raw scope equality, because
  // global actions are reachable from every scope and so genuinely compete with
  // that scope's own keys. Two actions in *different* non-global scopes may
  // share a key ('g' is Diagnostics at the menu and jump-to-top in a list).
  for (const surface of SURFACES) {
    for (const scope of SCOPES) {
      const seen = new Map();
      for (const action of actionsForScope(scope, surface)) {
        for (const key of [action.defaultKey, ...(action.aliases ?? [])]) {
          if (!key) continue;
          assert.ok(
            !seen.has(key),
            `${surface}/${scope}: "${key}" claimed by both ${seen.get(key)} and ${action.id}`
          );
          seen.set(key, action.id);
        }
      }
    }
  }
});
