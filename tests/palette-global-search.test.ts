// Task 7, Step 3: the palettes surfacing global search, not just actions.
//
// The palette is a raw-mode overlay and the GUI one needs a DOM, so neither
// end-to-end path is testable here. What *is* testable — and what actually
// broke twice while writing this — is the merge: actions must render instantly
// from the synchronous registry, and the slow live results must fold in around
// them without reordering under the user's cursor or arriving out of order.

import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeSearchGroups } from '../branches/tui/command-palette.js';
import { paletteResults } from '../branches/tui/command-palette.js';
import type { SearchCategory, SearchGroup } from '../branches/shared/ui/search-index.js';

function group(category: SearchCategory, titles: readonly string[], bestScore: number): SearchGroup {
  return {
    category,
    bestScore,
    truncated: false,
    hidden: 0,
    results: titles.map(title => ({
      item: { id: title, title, subtitle: '', keywords: null, category, data: { navActionId: 'nav.health' } },
      score: bestScore,
      positions: []
    }))
  };
}

test('actions stay first, however strongly a live category matches', async () => {
  // The palette is a keyboard tool before it is a search box: Enter on the
  // first row must keep meaning "run the obvious action". A journal line
  // outscoring it must not steal that position.
  const actions = paletteResults('menu', 'help');
  const merged = mergeSearchGroups(actions, [group('Journal', ['helpful kernel message'], 999)]);

  assert.equal(merged[0].item.id, actions[0].item.id);
  assert.ok(merged.length > actions.length, 'the live rows must still be reachable');
});

test('a search row carries the screen that owns it, so Enter can go there', () => {
  const merged = mergeSearchGroups([], [group('Journal', ['i2c timed out'], 10)]);
  const row = merged.find(entry => entry.item.title === 'i2c timed out');

  assert.ok(row, 'the merged list must contain the search row');
  assert.ok('data' in row.item, 'a search row carries its data payload');
  const data = row.item.data;
  assert.ok(typeof data === 'object' && data !== null);
  assert.equal(Reflect.get(data, 'navActionId'), 'nav.health');
  assert.equal(row.category, 'Journal', 'the row must know its heading');
});

test('groups keep the index order the search gave them', () => {
  // search() already ranked the categories by best match; re-sorting here
  // would quietly override that.
  const merged = mergeSearchGroups([], [
    group('Journal', ['a'], 10),
    group('Kernel', ['b'], 90)
  ]);
  assert.deepEqual(merged.map(entry => entry.category), ['Journal', 'Kernel']);
});

test('no search results leaves the action list exactly as it was', () => {
  // The fallback path: no index wired, or every provider unavailable. The
  // palette must be no worse than it was before this feature existed.
  const actions = paletteResults('menu', 'help');
  assert.deepEqual(mergeSearchGroups(actions, []), actions);
  assert.deepEqual(mergeSearchGroups(actions, null), actions);
});
