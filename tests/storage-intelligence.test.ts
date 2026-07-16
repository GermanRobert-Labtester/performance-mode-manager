// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyBlockDevice,
  parseSchedulerFile,
  recommendScheduler,
  computeIoLatencySnapshot,
} from '../branches/shared/monitoring/storage-intelligence.js';

test('classifyBlockDevice distinguishes nvme and rotational disks', () => {
  assert.equal(classifyBlockDevice({ name: 'nvme0n1', rotational: 0 }), 'nvme');
  assert.equal(classifyBlockDevice({ name: 'sda', rotational: 1 }), 'hdd');
});

test('recommendScheduler picks none for NVMe', () => {
  const rec = recommendScheduler('nvme', ['none', 'mq-deadline', 'bfq']);
  assert.equal(rec.suggested, 'none');
});

test('computeIoLatencySnapshot derives average latencies', () => {
  const prev = {
    device: 'nvme0n1',
    readsCompleted: 100,
    writesCompleted: 50,
    timeReadingMs: 1000,
    timeWritingMs: 500,
    weightedTimeIoMs: 1800,
    timeIoMs: 1200,
  };
  const curr = {
    device: 'nvme0n1',
    readsCompleted: 200,
    writesCompleted: 100,
    timeReadingMs: 1200,
    timeWritingMs: 700,
    weightedTimeIoMs: 2200,
    timeIoMs: 1500,
  };
  const snap = computeIoLatencySnapshot(prev, curr, 1000);
  assert.equal(snap.readOps, 100);
  assert.equal(snap.avgReadLatencyMs, 2);
});

test('parseSchedulerFile reads active scheduler', () => {
  const parsed = parseSchedulerFile('[none] mq-deadline kyber bfq');
  assert.equal(parsed.active, 'none');
  assert.ok(parsed.available.includes('bfq'));
});