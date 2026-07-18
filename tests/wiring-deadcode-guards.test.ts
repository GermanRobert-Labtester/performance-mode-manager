// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Wiring & dead-code guards: every registered surface must resolve.
 * These tests catch "menu entry does nothing", orphan IPC, missing tabs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ACTIONS, allActions } from '../branches/shared/ui/action-registry.js';
import { SEARCH_CATEGORIES } from '../branches/shared/ui/search-index.js';
import { SUBSYSTEMS as V5_SUBSYSTEMS } from '../branches/shared/linux-v5/feature-catalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8');

test('action registry has no duplicate ids', () => {
  const seen = new Set();
  for (const a of ACTIONS) {
    assert.ok(!seen.has(a.id), `duplicate action id ${a.id}`);
    seen.add(a.id);
  }
});

test('every GUI nav action with guiTab has matching HTML tab button and panel', () => {
  const html = read('branches/gui/enhanced-index.html');
  for (const action of ACTIONS) {
    if (!action.guiTab || !action.surfaces?.includes('gui')) continue;
    assert.ok(
      html.includes(`data-tab="${action.guiTab}"`),
      `${action.id} guiTab ${action.guiTab} missing data-tab button`,
    );
    assert.ok(
      html.includes(`id="${action.guiTab}"`),
      `${action.id} guiTab ${action.guiTab} missing panel id`,
    );
  }
});

test('every TUI nav.* action has a handler registration in tui-app.js', () => {
  const tui = read('branches/tui/tui-app.ts');
  for (const action of ACTIONS) {
    if (!action.surfaces?.includes('tui')) continue;
    if (!action.id.startsWith('nav.')) continue;
    const needle = `'${action.id}'`;
    assert.ok(tui.includes(needle), `TUI missing handler registration for ${action.id}`);
  }
});

test('preload ALLOWED_CHANNELS includes linux V3/V4/V5 snapshot channels', () => {
  const preload = read('branches/gui/preload.cjs');
  for (const ch of [
    'getLinuxV3Snapshot', 'explainLinuxV3',
    'getLinuxV4Snapshot', 'explainLinuxV4',
    'getLinuxV5Snapshot', 'explainLinuxV5',
  ]) {
    assert.ok(preload.includes(`'${ch}'`), `preload missing ${ch}`);
  }
});

test('main.js constructs LinuxV5Service and registers IPC', () => {
  const main = read('branches/gui/main.js');
  assert.ok(main.includes('LinuxV5Service'));
  assert.ok(main.includes('registerLinuxV5'));
  assert.ok(main.includes('asLinuxV5Query'));
});

test('gui-renderer constructs and destroys LinuxV5View', () => {
  const renderer = read('branches/gui/gui-renderer.js');
  assert.ok(renderer.includes('LinuxV5View'));
  assert.ok(renderer.includes('this.linuxV5.mount()'));
  assert.ok(renderer.includes('this.linuxV5?.destroy'));
  assert.ok(renderer.includes("'linux-v5'"));
  assert.ok(renderer.includes('this.linuxV6.mount()'));
  assert.ok(renderer.includes('this.linuxV6?.destroy'));
  assert.ok(renderer.includes("'linux-v6'"));
  assert.ok(renderer.includes('this.linuxV7.mount()'));
  assert.ok(renderer.includes('this.linuxV7?.destroy'));
  assert.ok(renderer.includes("'linux-v7'"));
});

test('i18n en and ar both define linuxV5 keys used by GUI', () => {
  const en = JSON.parse(read('branches/gui/locales/en.json'));
  const ar = JSON.parse(read('branches/gui/locales/ar.json'));
  const keys = [
    'linuxV5Tab', 'linuxV5Hint', 'linuxV5Loading', 'linuxV5Refresh',
    'linuxV5Filter', 'linuxV5FilterHint', 'linuxV5Catalog', 'linuxV5HealthScore',
    'linuxV5Synthesis', 'linuxV5Ask', 'linuxV5AskHint', 'linuxV5Explain',
    'linuxV5QueryRequired', 'linuxV5ExplainDone', 'linuxV5ExplainFailed', 'linuxV5NoMatches',
  ];
  for (const k of keys) {
    assert.equal(typeof en[k], 'string', `en missing ${k}`);
    assert.equal(typeof ar[k], 'string', `ar missing ${k}`);
    assert.ok(en[k].length > 0);
    assert.ok(ar[k].length > 0);
  }
});

test('SEARCH_CATEGORIES includes Linux V3 V4 V5', () => {
  for (const cat of ['Linux V3', 'Linux V4', 'Linux V5']) {
    assert.ok(SEARCH_CATEGORIES.includes(cat), `search categories missing ${cat}`);
  }
});

for (const sub of V5_SUBSYSTEMS) {
  test(`V5 intelligence module file exists for ${sub}`, () => {
    const file = path.join(root, 'branches/shared/linux-v5', `${sub}-intelligence.js`);
    assert.ok(existsSync(file), `missing ${file}`);
  });
}

test('diagnosis service imports linuxV5 risk rule and snapshot', () => {
  const src = read('branches/shared/diagnosis/diagnosis-service.js');
  assert.ok(src.includes('getLinuxV5Snapshot'));
  assert.ok(src.includes('linuxV5RiskRule'));
  assert.ok(src.includes('linuxV5:'));
});

test('headless API exposes /linux-v5 routes', () => {
  const src = read('branches/shared/headless-api-service.js');
  assert.ok(src.includes("route === '/linux-v5'"));
  assert.ok(src.includes('/linux-v5/feature/'));
});

test('codex snapshot includes linuxV5 section', () => {
  const src = read('branches/shared/codex/codex-diagnostics-service.js');
  assert.ok(src.includes('getLinuxV5Snapshot'));
  assert.ok(src.includes('linuxV5:'));
});

test('nl-command-parser maps linux v5 keywords to nav.linuxV5', () => {
  const src = read('branches/shared/qol/nl-command-parser.js');
  assert.ok(src.includes("actionId: 'nav.linuxV5'"));
  assert.ok(src.includes('waydroid') || src.includes('lvm'));
});

for (const edition of ['linuxDeep', 'linuxV3', 'linuxV4', 'linuxV5', 'linuxV6', 'linuxV7']) {
  test(`IPC module branches/gui/ipc/${edition}.js exists`, () => {
    assert.ok(existsSync(path.join(root, `branches/gui/ipc/${edition}.js`)));
  });
}

for (const edition of ['linuxDeep', 'linuxV3', 'linuxV4', 'linuxV5', 'linuxV6', 'linuxV7']) {
  test(`IPC validator branches/shared/ipc-validators/${edition}.js exists`, () => {
    assert.ok(existsSync(path.join(root, `branches/shared/ipc-validators/${edition}.js`)));
  });
}

test('gui ipc directory only contains .js modules (no orphan temp files)', () => {
  const dir = path.join(root, 'branches/gui/ipc');
  for (const name of readdirSync(dir)) {
    assert.ok(name.endsWith('.js'), `unexpected ipc file ${name}`);
  }
});

test('allActions() matches ACTIONS length', () => {
  assert.equal(allActions().length, ACTIONS.length);
});

test('menu-scope defaultKeys are unique', () => {
  const seen = new Map();
  for (const a of ACTIONS) {
    if (a.scope !== 'menu' || !a.defaultKey) continue;
    assert.ok(!seen.has(a.defaultKey),
      `menu key ${a.defaultKey} claimed by ${seen.get(a.defaultKey)} and ${a.id}`);
    seen.set(a.defaultKey, a.id);
  }
});

test('nav.linuxV5 is registered for both tui and gui', () => {
  const action = ACTIONS.find(a => a.id === 'nav.linuxV5');
  assert.ok(action);
  assert.ok(action.surfaces.includes('tui'));
  assert.ok(action.surfaces.includes('gui'));
  assert.equal(action.guiTab, 'linux-v5');
});

test('shared backend never imports from gui/ or tui/ (dependency direction)', () => {
  const sharedRoot = path.join(root, 'branches', 'shared');
  const offenders = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(js|ts|cjs|mjs)$/.test(entry.name)) {
        const source = readFileSync(full, 'utf8');
        if (/from\s+['"][^'"]*\.\.\/(gui|tui)\//.test(source)
          || /import\s*\(\s*['"][^'"]*\.\.\/(gui|tui)\//.test(source)) {
          offenders.push(path.relative(root, full));
        }
      }
    }
  };
  walk(sharedRoot);
  assert.deepEqual(
    offenders,
    [],
    `shared/ must not depend on frontend code; move the helper into shared/ instead: ${offenders.join(', ')}`,
  );
});
