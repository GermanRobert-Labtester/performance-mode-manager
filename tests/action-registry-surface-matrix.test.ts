// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Per-action surface matrix: every ACTIONS entry gets its own assertions so a
 * single broken nav never hides inside a loop summary.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS } from '../branches/shared/ui/action-registry.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'branches/gui/enhanced-index.html'), 'utf8');
const tui = readFileSync(path.join(root, 'branches/tui/tui-app.ts'), 'utf8');
const renderer = readFileSync(path.join(root, 'branches/gui/gui-renderer.js'), 'utf8');

const SURFACES = new Set(['tui', 'gui']);

for (const action of ACTIONS) {
  test(`action ${action.id} has required registry fields`, () => {
    assert.equal(typeof action.id, 'string');
    assert.ok(action.id.length > 0);
    assert.equal(typeof action.title, 'string');
    assert.ok(action.title.length > 0);
    assert.ok(Array.isArray(action.surfaces));
    assert.ok(action.surfaces.length >= 1);
    for (const s of action.surfaces) {
      assert.ok(SURFACES.has(s) || typeof s === 'string', `unknown surface ${s}`);
    }
    if (action.defaultKey != null) {
      assert.equal(typeof action.defaultKey, 'string');
      assert.ok(action.defaultKey.length > 0);
    }
    if (action.guiTab) {
      assert.ok(action.surfaces.includes('gui'), `${action.id} has guiTab without gui surface`);
    }
  });
}

// Nav actions with GUI tabs
const guiNav = ACTIONS.filter(a => a.guiTab && a.surfaces?.includes('gui'));
for (const action of guiNav) {
  test(`GUI nav ${action.id} panel+button exist for tab ${action.guiTab}`, () => {
    assert.ok(html.includes(`data-tab="${action.guiTab}"`), `button ${action.guiTab}`);
    assert.ok(html.includes(`id="${action.guiTab}"`), `panel ${action.guiTab}`);
  });
}

// Nav actions on TUI
const tuiNav = ACTIONS.filter(a => a.id.startsWith('nav.') && a.surfaces?.includes('tui'));
for (const action of tuiNav) {
  test(`TUI nav ${action.id} is referenced in tui-app.js`, () => {
    assert.ok(tui.includes(`'${action.id}'`), action.id);
  });
}

test('renderer switchTab map covers linux-v3/v4/v5/v6/v7', () => {
  for (const tab of ['linux-v3', 'linux-v4', 'linux-v5', 'linux-v6', 'linux-v7']) {
    assert.ok(renderer.includes(`'${tab}'`), `renderer missing ${tab}`);
  }
});
