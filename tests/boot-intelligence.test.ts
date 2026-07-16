// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSystemdAnalyzeTime,
  parseSystemdAnalyzeBlame,
  diffBootSnapshots,
  suggestBootOptimizations,
} from '../branches/shared/monitoring/boot-intelligence.js';

test('parseSystemdAnalyzeTime extracts segment durations', () => {
  const timing = parseSystemdAnalyzeTime(
    'Startup finished in 3.000s (firmware) + 709ms (kernel) + 12.043s (userspace) = 21.663s\n' +
    'graphical.target reached after 12.015s in userspace.'
  );
  assert.equal(timing.totalSec, 21.663);
  assert.equal(timing.userspaceSec, 12.015);
  assert.ok(timing.segments.kernel < 1);
});

test('diffBootSnapshots finds regressions', () => {
  const previous = {
    timing: { totalSec: 20 },
    blame: [{ unit: 'dnf-makecache.service', durationSec: 2 }],
  };
  const current = {
    timing: { totalSec: 24 },
    blame: [{ unit: 'dnf-makecache.service', durationSec: 9 }],
  };
  const diff = diffBootSnapshots(previous, current);
  assert.equal(diff.regressions.length, 1);
  assert.equal(diff.regressions[0].unit, 'dnf-makecache.service');
  assert.ok(diff.totalDeltaSec > 0);
});

test('suggestBootOptimizations surfaces known slow units', () => {
  const blame = parseSystemdAnalyzeBlame('4.267s NetworkManager-wait-online.service\n8.767s dnf-makecache.service');
  const suggestions = suggestBootOptimizations(blame);
  assert.ok(suggestions.some(s => s.unit.includes('NetworkManager-wait-online')));
});