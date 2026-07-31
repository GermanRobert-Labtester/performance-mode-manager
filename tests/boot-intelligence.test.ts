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
    recordedAt: 1,
    kernel: '6.1',
    timing: { segments: {}, totalSec: 20, userspaceSec: 15 },
    blame: [{ unit: 'dnf-makecache.service', durationSec: 2, service: 'dnf-makecache.service' }],
  };
  const current = {
    recordedAt: 2,
    kernel: '6.1',
    timing: { segments: {}, totalSec: 24, userspaceSec: 19 },
    blame: [{ unit: 'dnf-makecache.service', durationSec: 9, service: 'dnf-makecache.service' }],
  };
  const diff = diffBootSnapshots(previous, current);
  assert.equal(diff.regressions.length, 1);
  assert.equal(diff.regressions[0]?.unit, 'dnf-makecache.service');
  assert.ok((diff.totalDeltaSec ?? 0) > 0);
});

test('suggestBootOptimizations surfaces known slow units', () => {
  const blame = parseSystemdAnalyzeBlame('4.267s NetworkManager-wait-online.service\n8.767s dnf-makecache.service');
  const suggestions = suggestBootOptimizations(blame);
  assert.ok(suggestions.some(s => s.unit.includes('NetworkManager-wait-online')));
});
