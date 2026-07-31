import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';

import {
  CommandPalette,
  parseGlobalSearchResponse,
} from '../branches/gui/gui-command-palette.js';

function searchPayload(actionId = 'nav.health'): unknown {
  return {
    success: true,
    groups: [{
      category: 'Journal',
      results: [{
        score: 10,
        positions: [0, 1, -1, 9000],
        item: {
          id: 'i2c-timeout',
          title: 'i2c timeout',
          subtitle: 'kernel warning',
          actionId,
        },
      }],
    }],
  };
}

test('GUI palette validates live rows and allowlists their destination action', () => {
  const groups = parseGlobalSearchResponse(searchPayload());
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.results[0]?.item.actionId, 'nav.health');
  assert.deepEqual(groups[0]?.results[0]?.positions, [0, 1]);
  assert.deepEqual(parseGlobalSearchResponse(searchPayload('app.quit')), [], 'TUI-only actions cannot cross into GUI dispatch');
  assert.deepEqual(parseGlobalSearchResponse(searchPayload('../navigate')), []);
  assert.deepEqual(parseGlobalSearchResponse({ success: true, groups: [{ category: 'Unknown', results: [] }] }), []);
  assert.deepEqual(parseGlobalSearchResponse({ success: false, groups: [] }), []);
});

test('clearing a GUI palette query invalidates an older live search response', async () => {
  let resolveOld: (value: unknown) => void = () => {};
  const oldResponse = new Promise<unknown>((resolve) => { resolveOld = resolve; });
  const palette = new CommandPalette({
    bindings: new Map(),
    onRun: () => {},
    search: query => query === 'old' ? oldResponse : Promise.resolve(searchPayload()),
  });
  palette.open = true;
  palette.requestSearch('old');
  await Promise.resolve();
  palette.filter('');
  resolveOld(searchPayload());
  await setImmediate();
  assert.deepEqual(palette.searchGroups, []);
});

test('a new GUI palette query never renders stale live groups while loading', () => {
  const palette = new CommandPalette({ bindings: new Map(), onRun: () => {} });
  palette.searchGroups = parseGlobalSearchResponse(searchPayload());
  palette.filter('health');
  assert.deepEqual(palette.searchGroups, []);
  assert.ok(palette.results.every(result => result.group === null));
});

test('GUI palette dispatch refuses unknown and non-GUI action identifiers', () => {
  const calls: string[] = [];
  const palette = new CommandPalette({ bindings: new Map(), onRun: actionId => calls.push(actionId) });
  palette.run('../escape');
  palette.run('app.quit');
  palette.run('nav.health');
  assert.deepEqual(calls, ['nav.health']);
});
