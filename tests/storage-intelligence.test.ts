import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyBlockDevice,
  parseSchedulerFile,
  recommendScheduler,
  computeIoLatencySnapshot,
  computeDiskstatsLatencyBatch,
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
  assert.ok(snap);
  assert.equal(snap.readOps, 100);
  assert.equal(snap.avgReadLatencyMs, 2);
});

test('computeIoLatencySnapshot clamps reset counters instead of reporting negative I/O', () => {
  const previous = {
    device: 'sda', readsCompleted: 100, writesCompleted: 100,
    timeReadingMs: 500, timeWritingMs: 500, weightedTimeIoMs: 1000, timeIoMs: 900,
  };
  const current = {
    device: 'sda', readsCompleted: 5, writesCompleted: 4,
    timeReadingMs: 20, timeWritingMs: 10, weightedTimeIoMs: 30, timeIoMs: 25,
  };
  const snapshot = computeIoLatencySnapshot(previous, current, 1000);
  assert.ok(snapshot);
  assert.equal(snapshot.readOps, 0);
  assert.equal(snapshot.writeOps, 0);
  assert.equal(snapshot.utilPercent, 0);
});

test('parseSchedulerFile reads active scheduler', () => {
  const parsed = parseSchedulerFile('[none] mq-deadline kyber bfq');
  assert.equal(parsed.active, 'none');
  assert.ok(parsed.available.includes('bfq'));
});

test('computeDiskstatsLatencyBatch owns previous samples across refreshes', () => {
  const line = (reads: number, writes: number, readMs: number, writeMs: number, ioMs: number) => (
    `259 0 nvme0n1 ${reads} 0 0 ${readMs} ${writes} 0 0 ${writeMs} 0 ${ioMs} ${readMs + writeMs}`
  );
  const first = computeDiskstatsLatencyBatch(new Map(), line(10, 5, 100, 50, 120), 0);
  assert.equal(first.samples.length, 0);
  const second = computeDiskstatsLatencyBatch(first.current, line(20, 10, 130, 70, 160), 1000);
  assert.equal(second.samples[0]?.device, 'nvme0n1');
  assert.equal(second.samples[0]?.readOps, 10);
});
