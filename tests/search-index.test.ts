// Task 7: global search across actions and live system data.
//
// The index is the one place where "search" stops meaning "filter the command
// palette" and starts meaning "tell me everything this machine knows about
// i2c". That breadth is the risk: the data comes from providers that read
// /proc, journald, and fwupd, any of which can be slow, empty, or broken on a
// given box. So the tests below care less about ranking minutiae and more
// about the index staying useful when a provider misbehaves.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSearchIndex, SEARCH_CATEGORIES,
  type SearchGroup, type SearchProvider, type SearchResult
} from '../branches/shared/ui/search-index.js';

// A provider that records how many times it was asked, so laziness and
// caching are observable rather than assumed.
function countingProvider(category: string, rows: readonly { id: string; title: string; subtitle: string }[]) {
  const provider = {
    category,
    calls: 0,
    load: async () => {
      provider.calls += 1;
      return rows;
    }
  };
  return provider;
}

function rowsOf(group: SearchGroup | undefined) {
  assert.ok(group, 'expected a populated result group');
  return group.results.map(result => result.item.title);
}

function groupFor(result: SearchResult, category: string) {
  return result.groups.find(group => group.category === category);
}

const ACTION_ROWS = [
  { id: 'i2c.reload', title: 'Reload i2c modules', subtitle: 'Re-probe the i2c bus' },
  { id: 'zram.toggle', title: 'Toggle zram', subtitle: 'Compressed swap' }
];

const KERNEL_ROWS = [
  { id: 'k1', title: 'i2c_hid_acpi', subtitle: 'Parameter status: loaded' }
];

const JOURNAL_ROWS = [
  { id: 'j1', title: 'i2c_designware: controller timed out', subtitle: 'kernel, 12:04' }
];

function indexWith(
  providers: readonly SearchProvider[],
  options: { ttlMs?: number; providerTimeoutMs?: number; logWarn?: (message: string) => void } = {}
) {
  return createSearchIndex({ providers, ...options });
}

test('results are grouped by category', async () => {
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    countingProvider('Kernel', KERNEL_ROWS)
  ]);

  const result = await index.search('i2c');
  const categories = result.groups.map(group => group.category);

  assert.deepEqual([...categories].sort(), ['Actions', 'Kernel']);
  assert.deepEqual(rowsOf(groupFor(result, 'Kernel')), ['i2c_hid_acpi']);
  assert.deepEqual(rowsOf(groupFor(result, 'Actions')), ['Reload i2c modules']);
});

test('an empty query lists everything rather than nothing', async () => {
  // Matches fuzzy.js: an empty needle matches all. An empty search box should
  // show the user what is searchable, not an empty pane.
  const index = indexWith([countingProvider('Actions', ACTION_ROWS)]);

  const result = await index.search('');

  assert.equal(result.total, 2);
  assert.deepEqual(rowsOf(groupFor(result, 'Actions')), ['Reload i2c modules', 'Toggle zram']);
});

test('a query matching nothing yields no groups, not an empty group', async () => {
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    countingProvider('Kernel', KERNEL_ROWS)
  ]);

  const result = await index.search('qqqqzzzz');

  assert.equal(result.total, 0);
  assert.deepEqual(result.groups, [], 'an empty group would render a heading with nothing under it');
});

test('a category with no data contributes no group', async () => {
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    countingProvider('Firmware', []) // no fwupd devices on this box
  ]);

  const result = await index.search('i2c');

  assert.equal(groupFor(result, 'Firmware'), undefined);
});

test('a provider that throws is skipped, and the other categories still answer', async () => {
  // The whole point: a broken journald must not cost the user their actions.
  const warnings: string[] = [];
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    { category: 'Journal', load: async () => { throw new Error('journald unavailable'); } }
  ], { logWarn: (message: string) => warnings.push(message) });

  const result = await index.search('i2c');

  assert.deepEqual(rowsOf(groupFor(result, 'Actions')), ['Reload i2c modules']);
  assert.equal(groupFor(result, 'Journal'), undefined);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Journal/, 'the warning must name the category that failed');
});

test('a provider that hangs is dropped on a deadline, like one that throws', async () => {
  // Not hypothetical: getFwupdDevices() shells out to `fwupdmgr refresh` with a
  // 45-second timeout, and getSecurityAudit() to `systemd-analyze security`.
  // Wiring either straight in would make a keystroke hang for 45 seconds. The
  // deadline is what makes it safe to offer those categories at all.
  const warnings: string[] = [];
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    { category: 'Firmware', load: () => new Promise(() => {}) } // never settles
  ], { logWarn: (message: string) => warnings.push(message), providerTimeoutMs: 20 });

  const started = Date.now();
  const result = await index.search('i2c');
  const elapsed = Date.now() - started;

  assert.ok(elapsed < 500, `search waited ${elapsed}ms on a hung provider`);
  assert.deepEqual(rowsOf(groupFor(result, 'Actions')), ['Reload i2c modules']);
  assert.equal(groupFor(result, 'Firmware'), undefined);
  assert.match(warnings[0], /Firmware/);
  assert.match(warnings[0], /timed out|slow/i, 'the warning should say why, not just that');
});

test('a provider that answers within the deadline is kept', async () => {
  // The deadline must not be so eager that a merely-slow source is useless.
  const index = indexWith([
    { category: 'Kernel', load: async () => { await new Promise(r => setTimeout(r, 5)); return KERNEL_ROWS; } }
  ], { logWarn: () => {}, providerTimeoutMs: 200 });

  const result = await index.search('i2c');
  assert.deepEqual(rowsOf(groupFor(result, 'Kernel')), ['i2c_hid_acpi']);
});

test('a timed-out provider leaves no timer holding the process open', async () => {
  // A leaked setTimeout keeps node alive after the work is done — the kind of
  // bug that only shows up as a CLI that will not exit.
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    { category: 'Journal', load: async () => { await new Promise(r => setTimeout(r, 5)); return JOURNAL_ROWS; } }
  ], { logWarn: () => {}, providerTimeoutMs: 1000 });

  await index.search('i2c');
  // If the 1000ms deadline timer were still pending, this handle count would
  // include it well after the search resolved.
  const pending = process.getActiveResourcesInfo().filter(r => r === 'Timeout');
  assert.equal(pending.length, 0, 'the deadline timer must be cleared once the provider answers');
});

test('a provider returning a non-array is skipped rather than trusted', async () => {
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    { category: 'Kernel', load: async () => null }
  ], { logWarn: () => {} });

  const result = await index.search('i2c');
  assert.equal(groupFor(result, 'Kernel'), undefined);
});

test('a row matches on its title and subtitle', async () => {
  const index = indexWith([
    { category: 'Kernel', load: async () => [{ id: 'k', title: 'nothing', subtitle: 'about i2c buses' }] }
  ], { logWarn: () => {} });

  const result = await index.search('i2c');
  assert.equal(result.total, 1, 'the subtitle carries real prose worth matching');
});

test('keywords replace what is matched, so a long title cannot match everything', async () => {
  // Found by running the real thing. Two ways a process row matched "i2c" on
  // no evidence: its generated subtitle ("pid 6170 · 2.9% cpu" contains i-2-c),
  // and its title, which is the full command line — i-2-c is a subsequence of
  // almost any 400-character firefox invocation. Both scored level with a real
  // `i2c i2c-3: SMBus Timeout!` from the journal.
  // Copied from an actual process list on this machine, not invented: a made-up
  // one did not happen to contain i-2-c and the precondition below caught it.
  const firefox = '/usr/lib64/firefox/firefox -contentproc -isForBrowser -prefsHandle 0:48091 '
    + '-prefMapHandle 1:289312 -jsInitHandle 2:156120 -parentBuildID 20260706145114 -sandboxReporter 3 '
    + '-chrootClient 4 -ipcHandle 5 -initialChannelId {b5a36206-cf0c-443b-a509-c6a781c30d7d} -parentPid 76505 '
    + '-greomni /usr/lib64/firefox/omni.ja -appDir /usr/lib64/firefox/browser 10 tab';
  const index = indexWith([
    { category: 'Processes', load: async () => [
      { id: 'p1', title: firefox, subtitle: 'pid 6170 · 2.9% cpu', keywords: 'firefox 6170' },
      { id: 'p2', title: 'i2c_hid_worker --daemon', subtitle: 'pid 42 · 0.1% cpu', keywords: 'i2c_hid_worker 42' }
    ] }
  ], { logWarn: () => {} });

  // Precondition: without the override, the firefox title really does match —
  // otherwise this test would pass for the wrong reason.
  const { fuzzyMatch } = await import('../branches/shared/ui/fuzzy.js');
  assert.ok(fuzzyMatch('i2c', firefox), 'the raw command line must match, or this proves nothing');

  const byName = await index.search('i2c');
  assert.deepEqual(rowsOf(groupFor(byName, 'Processes')), ['i2c_hid_worker --daemon'],
    'a long command line must not buy relevance it has not earned');

  // …but the pid must still be findable, which is the reason it is shown.
  const byPid = await index.search('6170');
  assert.equal(groupFor(byPid, 'Processes')?.results.length, 1);
});

test('rows missing a title are dropped, not rendered as undefined', async () => {
  const index = indexWith([
    { category: 'Actions', load: async () => [{ id: 'x' }, ...ACTION_ROWS] }
  ], { logWarn: () => {} });

  const result = await index.search('');
  assert.equal(result.total, 2, 'the untitled row should not reach the UI');
});

test('ranking floats the strongest match to the top group', async () => {
  // A category whose best hit is stronger should come first, otherwise a fixed
  // category order buries the answer the user actually wanted.
  //
  // The strong hit is deliberately in the category that sorts LATER in
  // SEARCH_CATEGORIES. Putting it in the earlier one made this test pass
  // against a plain category-order sort, proving nothing.
  assert.ok(
    SEARCH_CATEGORIES.indexOf('Journal') > SEARCH_CATEGORIES.indexOf('Kernel'),
    'this test is only meaningful while Journal sorts after Kernel'
  );
  // The weak row must genuinely match "i2c" (i…2…c as a subsequence) — a row
  // that simply does not match produces no group at all, and then the
  // assertion below holds for a reason that has nothing to do with ranking.
  const index = indexWith([
    countingProvider('Kernel', [{ id: 'k', title: 'init 2 channels', subtitle: '' }]),
    countingProvider('Journal', [{ id: 'j', title: 'i2c', subtitle: '' }])
  ]);

  const result = await index.search('i2c');

  assert.equal(result.groups.length, 2, 'both categories must match, or this tests nothing');
  assert.equal(result.groups[0].category, 'Journal', 'the exact hit should outrank the scattered one');
});

test('the index is lazy: constructing it reads nothing', () => {
  const provider = countingProvider('Actions', ACTION_ROWS);
  indexWith([provider]);
  assert.equal(provider.calls, 0, 'constructing must not touch /proc or journald');
});

test('a second search reuses the cached rows instead of re-reading', async () => {
  const provider = countingProvider('Actions', ACTION_ROWS);
  const index = indexWith([provider]);

  await index.search('i2c');
  await index.search('zram');

  assert.equal(provider.calls, 1, 'the second query must not re-read the source');
});

test('invalidate forces the next search to re-read', async () => {
  const provider = countingProvider('Actions', ACTION_ROWS);
  const index = indexWith([provider]);

  await index.search('i2c');
  index.invalidate();
  await index.search('i2c');

  assert.equal(provider.calls, 2);
});

test('concurrent searches share one load rather than stampeding the source', async () => {
  const provider = countingProvider('Actions', ACTION_ROWS);
  const index = indexWith([provider]);

  await Promise.all([index.search('i2c'), index.search('i2c'), index.search('i2c')]);

  assert.equal(provider.calls, 1, 'three parallel queries must not mean three /proc walks');
});

test('limit caps each group, and total reports what was actually returned', async () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, title: `i2c worker ${i}`, subtitle: '' }));
  const index = indexWith([countingProvider('Processes', many)]);

  const result = await index.search('i2c', { limit: 5 });

  assert.equal(groupFor(result, 'Processes')?.results.length, 5);
  assert.equal(result.total, 5);
  assert.equal(groupFor(result, 'Processes')?.truncated, true, 'the UI needs to say "and 45 more"');
});

test('the i2c acceptance case: one query, three kinds of answer', async () => {
  // Straight from the spec: searching "i2c" should surface the kernel
  // messages, the parameter status, and the actions that relate to it.
  const index = indexWith([
    countingProvider('Actions', ACTION_ROWS),
    countingProvider('Kernel', KERNEL_ROWS),
    countingProvider('Journal', JOURNAL_ROWS)
  ]);

  const result = await index.search('i2c');
  const categories = result.groups.map(group => group.category);

  assert.deepEqual([...categories].sort(), ['Actions', 'Journal', 'Kernel']);
  assert.equal(result.total, 3);
});

test('a 10k-row process list stays inside a sane time budget', async () => {
  const rows = Array.from({ length: 10_000 }, (_, i) => ({
    id: `p${i}`, title: `process-${i}`, subtitle: `pid ${i}`
  }));
  const index = indexWith([countingProvider('Processes', rows)]);

  await index.search(''); // pay the load cost outside the measurement
  const started = performance.now();
  await index.search('proc');
  const elapsed = performance.now() - started;

  assert.ok(elapsed < 500, `searching 10k rows took ${elapsed.toFixed(0)}ms, budget is 500ms`);
});

test('every category a provider may claim is a known one', () => {
  // The category list drives the UI's group headings; a typo'd category would
  // otherwise render as a heading nobody styled.
  assert.ok(SEARCH_CATEGORIES.includes('Actions'));
  assert.ok(SEARCH_CATEGORIES.includes('Processes'));
  assert.ok(SEARCH_CATEGORIES.includes('Kernel'));
  assert.ok(SEARCH_CATEGORIES.includes('Journal'));
  assert.ok(SEARCH_CATEGORIES.includes('Firmware'));
  assert.ok(SEARCH_CATEGORIES.includes('Services'));
});

test('a provider claiming an unknown category is refused at construction', () => {
  assert.throws(
    () => indexWith([{ category: 'Nonsense', load: async () => [] }]),
    /Nonsense/,
    'a typo should fail loudly at wiring time, not silently at render time'
  );
});
