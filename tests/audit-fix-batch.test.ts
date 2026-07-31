import assert from 'node:assert/strict';
import test from 'node:test';

import { unifyCrashTimeline, parseCoredumpctlList } from '../branches/shared/codex/crash-intelligence.js';
import { parseLanHostFromFibTrie } from '../branches/shared/benchmarking/network-latency.js';
import { computeOptimizationVerdict } from '../branches/shared/benchmarking/verdict-engine.js';
import { parseStressNgMetrics } from '../branches/shared/benchmarking/benchmark-suite-service.js';
import { restoreFromPreSnapshot } from '../branches/shared/verification/pre-action-snapshot.js';
import { isExplicitSuccess } from '../branches/shared/outcome.js';
import { parseNumactlHardware } from '../branches/shared/linux-deep/numa-io-intelligence.js';
import { buildHardwareFingerprint } from '../branches/shared/codex/impact-database.js';
import { runProfileAbComparison } from '../branches/shared/benchmarking/profile-ab-runner.js';
import { recoverInterruptedTransactions } from '../branches/shared/safety/startup-recovery.js';
import { JsonDb } from '../branches/shared/storage/json-db.js';
import { AuditJournal } from '../branches/shared/safety/audit-journal.js';
import { validRestoreconPath } from '../branches/shared/tuning/linux-wide-tuning-service.js';
import { asRestoreconPath } from '../branches/shared/ipc-validators/linuxWide.js';
import { hasStickyBit } from '../branches/shared/linux-deep/hardening-shell-intelligence.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

test('unifyCrashTimeline keeps distinct coredump rows', () => {
  const text = [
    'TIME                            PID  UID SIG COREEXE',
    'Sun 2026-07-19 10:00:01 CEST   100 1000 SIGSEGV firefox',
    'Sun 2026-07-19 11:00:01 CEST   200 1000 SIGABRT chrome',
    'Sun 2026-07-19 12:00:01 CEST   300 1000 SIGSEGV steam',
  ].join('\n');
  const rows = parseCoredumpctlList(text).map((r, i) => ({
    ...r,
    source: 'coredumpctl',
    timestamp: r.time,
    summary: `${r.comm} ${r.signal}`,
    signature: `coredump:${r.comm}:${r.signal}:${r.pid}:${i}`,
  }));
  const timeline = unifyCrashTimeline([rows]);
  assert.equal(timeline.length, 3);
});

test('parseLanHostFromFibTrie skips 0.0.0.0 and loopback', () => {
  const fib = `
             |-- 0.0.0.0
                /0 universe UNICAST
             |-- 192.168.1.42
                /32 host LOCAL
             |-- 127.0.0.1
                /32 host LOCAL
`;
  assert.equal(parseLanHostFromFibTrie(fib), '192.168.1.42');
  assert.equal(parseLanHostFromFibTrie('|-- 0.0.0.0\n/32 host LOCAL'), null);
});

test('computeOptimizationVerdict requires distinguishability for regressions', () => {
  const noisy = computeOptimizationVerdict({
    performanceDeltaPct: -10,
    confidence: { ci: { distinguishable: false }, unstable: false },
  });
  assert.equal(noisy.verdict, 'neutral');

  const real = computeOptimizationVerdict({
    performanceDeltaPct: -10,
    confidence: { ci: { distinguishable: true }, unstable: false },
  });
  assert.equal(real.verdict, 'less_efficient');
});

test('parseStressNgMetrics accepts real --metrics table rows', () => {
  // stress-ng --metrics columnar body (without the log prefix)
  const metrics = parseStressNgMetrics('cpu  452314  10.00  9.90  0.05  45231.40');
  assert.ok(metrics);
  assert.equal(metrics.opsPerSec, 45231.4);
  assert.ok(metrics.cpuPercent != null && metrics.cpuPercent > 90);
});

test('restoreFromPreSnapshot reports failure when all writes fail', async () => {
  const kernel = {
    writeSysctl: async () => {
      throw new Error('EACCES');
    },
  };
  const result = await restoreFromPreSnapshot(
    { capturedAt: Date.now(), values: { 'vm.swappiness': '60', 'vm.vfs_cache_pressure': '100' } },
    kernel,
  );
  assert.equal(result.success, false);
  assert.equal(result.restored.length, 0);
  assert.equal(result.failed.length, 2);
  assert.equal(isExplicitSuccess(result), false);
});

test('parseNumactlHardware uses base-10 for multi-digit CPUs', () => {
  const nodes = parseNumactlHardware('node 0 cpus: 0 1 8 9 10 11');
  assert.deepEqual(nodes[0]?.cpus, [0, 1, 8, 9, 10, 11]);
});

test('hardware fingerprint uses GiB not TiB for RAM', () => {
  const fp = buildHardwareFingerprint();
  // Fingerprint suffix must match ramGb field (both GiB).
  assert.match(fp.fingerprint, new RegExp(`\\|${fp.ramGb}g$`));
});

test('runProfileAbComparison aborts when all profile switches fail', async () => {
  const result = await runProfileAbComparison({
    profiles: ['a', 'b'],
    runsPerProfile: 1,
    settleMs: 0,
    switchProfileFn: async () => {
      throw new Error('auth expired');
    },
    runBenchmarkFn: async () => ({ score: 100 }),
  });
  assert.equal(result.ok, false);
  assert.match(String(result.error), /switch failed|aborted/i);
});

test('restorecon path validation accepts real roots and rejects traversal', () => {
  assert.equal(validRestoreconPath('/var/www/html'), '/var/www/html');
  assert.equal(validRestoreconPath('/home/user/.config'), '/home/user/.config');
  assert.equal(validRestoreconPath('/tmp/evil'), null);
  assert.equal(validRestoreconPath('/var/../etc/shadow'), null);
  assert.equal(validRestoreconPath('/etc/shadow'), null);
  assert.equal(asRestoreconPath('/etc/selinux'), '/etc/selinux');
  assert.equal(asRestoreconPath('/etc/shadow'), null);
  assert.equal(asRestoreconPath('/var/../../etc/passwd'), null);
});

test('hasStickyBit reads find -ls mode, not path text', () => {
  assert.equal(hasStickyBit('123 4 drwxrwxrwt 10 root root 4096 Jul 30 /tmp'), true);
  assert.equal(hasStickyBit('123 4 drwxrwxrwx 10 root root 4096 Jul 30 /var/tmp/leak'), false);
  assert.equal(hasStickyBit('not a find line with tmp in text'), false);
});

test('startup recovery marks missing snapshot as unrecoverable', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-audit-'));
  const db = new JsonDb({ dir, tables: { safety_transactions: [] } });
  await db.writeTable('safety_transactions', [{
    id: 'txn-missing-snap',
    status: 'applying',
    startedAt: Date.now(),
  }]);
  const engine = {
    getOpen: async () => [{ id: 'txn-missing-snap', status: 'applying', snapshot: null }],
    db,
  };
  const journal = new AuditJournal({ file: path.join(dir, 'journal.jsonl') });
  const recovery = await recoverInterruptedTransactions(engine, { journal });
  assert.equal(recovery.recovered, 0);
  assert.equal(recovery.unrecoverable, 1);
  const rows = await db.readTable('safety_transactions');
  assert.equal(rows[0].status, 'unrecoverable');
  await fs.rm(dir, { recursive: true, force: true });
});
