// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseLsmod,
  suggestModuleBlacklists,
  recommendThpPolicy,
  parseNumactlHardware,
  recommendRealtimePolicy,
  recommendIoScheduler,
  rankTcpCongestionAlgorithms,
  parseKernelHzConfig,
  renderSparkline,
  severityLevel,
  SEMANTIC_SEVERITY,
} from '../branches/shared/monitoring/advanced-tuning-intelligence.js';

test('parseLsmod extracts module names', () => {
  const text = 'Module                  Size  Used by\nnouveau              123 0\namdgpu               456 1\n';
  assert.deepEqual(parseLsmod(text), ['nouveau', 'amdgpu']);
});

test('suggestModuleBlacklists flags loaded optional modules', () => {
  const suggestions = suggestModuleBlacklists(['sp5100_tco', 'amdgpu'], { hasNvidiaDriver: true });
  assert.ok(suggestions.some(row => row.module === 'sp5100_tco'));
  assert.equal(suggestions.some(row => row.module === 'nouveau'), false);
});

test('recommendThpPolicy prefers never for audio workloads', () => {
  const rec = recommendThpPolicy('audio');
  assert.equal(rec.policy, 'never');
});

test('parseNumactlHardware detects multi-node systems', () => {
  const text = 'available: 2 nodes (0-1)\nnode 0 cpus: 0 1\nnode 0 size: 8192 MB\nnode 1 cpus: 2 3\n';
  const parsed = parseNumactlHardware(text);
  assert.equal(parsed.relevant, true);
  assert.ok(parsed.nodeCount >= 2);
});

test('parseNumactlHardware marks single node as not relevant', () => {
  const parsed = parseNumactlHardware('available: 1 nodes (0)\nnode 0 cpus: 0\n');
  assert.equal(parsed.relevant, false);
});

test('recommendRealtimePolicy suggests SCHED_FIFO for audio processes', () => {
  const rec = recommendRealtimePolicy({ pid: 42, comm: 'pipewire', isAudio: true }, 'audio');
  assert.equal(rec.suggested, 'SCHED_FIFO');
  assert.match(rec.command, /chrt -f -p 80 42/);
});

test('recommendIoScheduler picks none for mixed NVMe desktop', () => {
  const rec = recommendIoScheduler('nvme', 'mixed');
  assert.equal(rec.scheduler, 'none');
});

test('rankTcpCongestionAlgorithms prefers higher throughput and lower RTT', () => {
  const ranked = rankTcpCongestionAlgorithms([
    { algorithm: 'cubic', throughputMbps: 800, rttMs: 20 },
    { algorithm: 'bbr', throughputMbps: 950, rttMs: 18 },
  ]);
  assert.equal(ranked[0].algorithm, 'bbr');
});

test('parseKernelHzConfig reads CONFIG_HZ flags', () => {
  const hz = parseKernelHzConfig({ CONFIG_HZ_1000: 'y', CONFIG_NO_HZ_FULL: 'y' });
  assert.equal(hz.hz, 1000);
  assert.equal(hz.nohzFull, true);
});

test('renderSparkline produces compact history glyphs', () => {
  const line = renderSparkline([1, 2, 5, 3, 8], 5);
  assert.equal(line.length, 5);
  assert.match(line, /[▁▂▃▄▅▆▇█]/);
});

test('severityLevel maps thresholds to semantic levels', () => {
  assert.equal(severityLevel(50), 'healthy');
  assert.equal(severityLevel(75), 'warning');
  assert.equal(severityLevel(95), 'critical');
});

test('SEMANTIC_SEVERITY exposes text prefixes for colorblind users', () => {
  assert.equal(SEMANTIC_SEVERITY.warning.prefix, '[WARN]');
});