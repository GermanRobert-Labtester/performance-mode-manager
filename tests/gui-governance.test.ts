import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseBenchmarkResult,
  parseConfigSnapshots,
  parseGovernanceSnapshot,
} from '../branches/gui/gui-governance.js';

test('governance renderer validates and bounds IPC snapshot rows', () => {
  const snapshot = parseGovernanceSnapshot({
    processes: {
      ranked: [
        { pid: 42, name: 'worker', cpu: 2.5, rssBytes: 4096, impactScore: 8, hiddenTax: true },
        { pid: 'not-a-pid', name: '<script>' },
      ],
    },
    flatpak: { running: [{ appId: 'org.example.App', memoryBytes: 1024, impactScore: 3 }] },
    security: {
      audit: { active: true, cpuPercent: 0.5 },
      selinux: { mode: 'enforcing', denialsPerHour: 2 },
    },
  });

  assert.ok(snapshot);
  assert.deepEqual(snapshot.processes.ranked.map(row => row.pid), [42]);
  assert.equal(snapshot.flatpak.running[0]?.appId, 'org.example.App');
  assert.equal(snapshot.security.audit.active, true);
  assert.equal(parseGovernanceSnapshot('invalid'), null);
});

test('governance renderer accepts only rollback-compatible snapshot identifiers', () => {
  const snapshots = parseConfigSnapshots([
    { id: '1721200000000', label: 'pre-profile', capturedAt: 1721200000000 },
    { id: '../escape', label: 'unsafe', capturedAt: 1721200000001 },
    { id: '1721200000002', label: 'bad date', capturedAt: Number.NaN },
  ]);
  assert.deepEqual(snapshots, [
    { id: '1721200000000', label: 'pre-profile', capturedAt: 1721200000000 },
  ]);
});

test('governance benchmark uses BenchmarkService opsPerSec contract', () => {
  assert.deepEqual(parseBenchmarkResult({ available: true, opsPerSec: 1234.5 }), {
    available: true,
    opsPerSec: 1234.5,
    note: null,
  });
  assert.equal(parseBenchmarkResult({ available: true, score: 99 }).opsPerSec, 99);
  assert.equal(parseBenchmarkResult({ available: true, opsPerSec: 'fast' }).opsPerSec, null);
});
