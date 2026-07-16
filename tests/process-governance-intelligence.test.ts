// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseProcIo,
  parseProcStatusSwitches,
  parseCgroupCpuMax,
  parseCgroupMemoryMax,
  computeImpactScore,
  rankProcessesByImpact,
  parseFlatpakListLine,
  aggregateFlatpakSandboxMetrics,
  HIDDEN_TAX_CPU_MAX,
  HIDDEN_TAX_SCORE_MIN,
} from '../branches/shared/monitoring/process-governance-intelligence.js';

test('parseProcIo extracts read/write byte counters', () => {
  const io = parseProcIo('read_bytes: 4096\nwrite_bytes: 8192\n');
  assert.equal(io.readBytes, 4096);
  assert.equal(io.writeBytes, 8192);
});

test('parseProcStatusSwitches extracts context switch counts', () => {
  const switches = parseProcStatusSwitches(
    'voluntary_ctxt_switches:\t120\nnonvoluntary_ctxt_switches:\t45\n'
  );
  assert.equal(switches.voluntary, 120);
  assert.equal(switches.nonvoluntary, 45);
});

test('parseCgroupCpuMax converts quota/period to core count', () => {
  assert.deepEqual(parseCgroupCpuMax('max'), { unlimited: true, cores: null });
  assert.deepEqual(parseCgroupCpuMax('200000 100000'), { unlimited: false, cores: 2 });
});

test('parseCgroupMemoryMax parses byte suffixes', () => {
  assert.deepEqual(parseCgroupMemoryMax('max'), { unlimited: true, bytes: null });
  assert.deepEqual(parseCgroupMemoryMax('4096M'), { unlimited: false, bytes: 4096 * 1024 * 1024 });
});

test('computeImpactScore weights nonvoluntary context switches', () => {
  const lowCtxt = computeImpactScore({ cpu: 1, nonvoluntaryCtxt: 10 });
  const highCtxt = computeImpactScore({ cpu: 1, nonvoluntaryCtxt: 10_000 });
  assert.ok(highCtxt > lowCtxt);
});

test('rankProcessesByImpact flags hidden-tax processes', () => {
  const ranked = rankProcessesByImpact([
    { pid: 1, name: 'chrome', cpu: 40, rssBytes: 2e9 },
    { pid: 2, name: 'i2c', cpu: HIDDEN_TAX_CPU_MAX, rssBytes: 50e6, nonvoluntaryCtxt: 50_000 },
  ]);
  assert.equal(ranked[0].pid, 1);
  const hidden = ranked.find(row => row.pid === 2);
  assert.ok(hidden.impactScore >= HIDDEN_TAX_SCORE_MIN);
  assert.equal(hidden.hiddenTax, true);
});

test('parseFlatpakListLine and aggregateFlatpakSandboxMetrics sort by impact', () => {
  const app = parseFlatpakListLine('org.mozilla.firefox\tsystem\tactive');
  assert.equal(app.appId, 'org.mozilla.firefox');
  assert.equal(app.active, true);
  const sandboxes = aggregateFlatpakSandboxMetrics([
    { appId: 'a', memoryBytes: 100e6, cpuPercent: 2 },
    { appId: 'b', memoryBytes: 2e9, cpuPercent: 15 },
  ]);
  assert.equal(sandboxes[0].appId, 'b');
  assert.ok(sandboxes[0].impactScore > sandboxes[1].impactScore);
});