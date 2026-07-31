import assert from 'node:assert/strict';
import test from 'node:test';
import { fuzzyMatch, fuzzyFilter } from '../branches/shared/ui/fuzzy.js';

test('fuzzyMatch finds subsequences and reports their positions', () => {
  const match = fuzzyMatch('zra', 'Toggle zram analytics');
  assert.ok(match, 'expected "zra" to match "Toggle zram analytics"');
  assert.deepEqual(match.positions, [7, 8, 9]);
});

test('fuzzyMatch is case-insensitive in both directions', () => {
  assert.ok(fuzzyMatch('ZRAM', 'zram compression'));
  assert.ok(fuzzyMatch('zram', 'ZRAM Compression'));
});

test('fuzzyMatch returns null when characters are absent or out of order', () => {
  assert.equal(fuzzyMatch('xyz', 'Toggle zram analytics'), null);
  // All three letters are present, but not as a subsequence.
  assert.equal(fuzzyMatch('marz', 'zram'), null);
});

test('fuzzyMatch treats an empty needle as a match of every haystack', () => {
  const match = fuzzyMatch('', 'anything');
  assert.ok(match);
  assert.deepEqual(match.positions, []);
  assert.equal(match.score, 0);
});

test('fuzzyMatch rejects a needle longer than the haystack', () => {
  assert.equal(fuzzyMatch('zram analytics', 'zram'), null);
});

test('fuzzyMatch scores consecutive runs above scattered matches', () => {
  const consecutive = fuzzyMatch('zram', 'zram settings');
  const scattered = fuzzyMatch('zram', 'zoom ram');
  assert.ok(consecutive && scattered);
  assert.ok(consecutive.score > scattered.score);
});

test('fuzzyMatch scores word-boundary matches above mid-word ones', () => {
  const boundary = fuzzyMatch('cp', 'cpu profile');
  const midWord = fuzzyMatch('cp', 'accept');
  assert.ok(boundary && midWord);
  assert.ok(boundary.score > midWord.score);
});

test('fuzzyMatch treats dashes and underscores as word boundaries', () => {
  const dashed = fuzzyMatch('kp', 'kernel-params');
  const scored = fuzzyMatch('kp', 'kernel_params');
  const buried = fuzzyMatch('kp', 'bakeplate');
  assert.ok(dashed && scored && buried);
  assert.ok(dashed.score > buried.score);
  assert.ok(scored.score > buried.score);
});

test('fuzzyMatch prefers an earlier match when all else is equal', () => {
  const early = fuzzyMatch('a', 'abcdef');
  const late = fuzzyMatch('a', 'bcdefa');
  assert.ok(early && late);
  assert.ok(early.score > late.score);
});

test('fuzzyMatch handles non-string and empty haystacks without throwing', () => {
  assert.equal(fuzzyMatch('a', ''), null);
  assert.equal(fuzzyMatch('a', null), null);
  assert.equal(fuzzyMatch('a', undefined), null);
  assert.equal(fuzzyMatch(null, 'abc')?.score, 0);
});

test('fuzzyMatch matches non-ASCII text by code point', () => {
  const match = fuzzyMatch('ré', 'Rosé Pine réglage');
  assert.ok(match);
});

test('fuzzyFilter sorts by descending score and drops non-matches', () => {
  const items = [
    { title: 'zoom ram' },
    { title: 'zram settings' },
    { title: 'Kernel params' }
  ];
  const results = fuzzyFilter('zram', items, item => item.title);
  assert.equal(results.length, 2);
  assert.equal(results[0].item.title, 'zram settings');
  assert.equal(results[1].item.title, 'zoom ram');
});

test('fuzzyFilter with an empty needle returns every item in input order', () => {
  const items = [{ title: 'b' }, { title: 'a' }, { title: 'c' }];
  const results = fuzzyFilter('', items, item => item.title);
  assert.deepEqual(results.map(r => r.item.title), ['b', 'a', 'c']);
});

test('fuzzyFilter keeps input order for items that score equally', () => {
  // Both contain "ab" at the same offset with the same shape, so the sort must
  // be stable rather than reordering on a tie.
  const items = [{ title: 'abx' }, { title: 'aby' }, { title: 'abz' }];
  const results = fuzzyFilter('ab', items, item => item.title);
  assert.deepEqual(results.map(r => r.item.title), ['abx', 'aby', 'abz']);
});

test('fuzzyFilter exposes positions for match highlighting', () => {
  const results = fuzzyFilter('zr', [{ title: 'zram' }], item => item.title);
  assert.deepEqual(results[0].positions, [0, 1]);
});

test('fuzzyFilter tolerates items whose key is missing', () => {
  const items = [{ title: 'zram' }, {}, { title: null }];
  const results = fuzzyFilter('zram', items, item => item.title);
  assert.equal(results.length, 1);
});

test('fuzzyFilter returns an empty array for an empty item list', () => {
  const key = (item: { title?: string | null }): string | null | undefined => item.title;
  assert.deepEqual(fuzzyFilter('zram', [], key), []);
  assert.deepEqual(fuzzyFilter('zram', null, key), []);
});
