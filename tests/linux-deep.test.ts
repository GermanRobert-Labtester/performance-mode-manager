import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_DEEP_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-deep/feature-catalog.js';
import {
  parseProcStatLine, simulateNiceWeight, SCHED_POLICY, CFS_WEIGHT_TABLE,
} from '../branches/shared/linux-deep/scheduling-intelligence.js';
import { scoreSshdConfig, parsePamStack } from '../branches/shared/linux-deep/pam-ssh-intelligence.js';
import {
  buildRiskScore, classifyWorkload, explainSnapshotNaturalLanguage,
} from '../branches/shared/linux-deep/cross-subsystem-intelligence.js';
import { BPFTRACE_SCRIPTS } from '../branches/shared/codex/bpftrace-library.js';
import { getLinuxDeepSnapshot } from '../branches/shared/linux-deep/index.js';

test('feature catalog has 160 entries', () => {
  assert.equal(LINUX_DEEP_FEATURES.length, 160);
  assert.equal(getFeatureById(1)?.subsystem, 'scheduling');
  assert.equal(getFeatureById(160)?.subsystem, 'cross-subsystem');
});

test('countImplemented reports full collector wiring', () => {
  const stats = countImplemented();
  assert.equal(stats.total, 160);
  assert.equal(stats.implemented, 160);
  assert.ok(SUBSYSTEMS.length >= 8);
});

test('parseProcStatLine extracts policy and nice', () => {
  // proc(5): field 19 = nice (tail[16]), field 41 = policy (tail[38]).
  const line = '1234 (stress-ng) R 1 1234 1234 0 -1 4194304 500 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0';
  const row = parseProcStatLine(line);
  assert.ok(row);
  assert.equal(row.pid, 1234);
  assert.equal(row.comm, 'stress-ng');
  assert.equal(row.policyName, SCHED_POLICY[0]);
  assert.equal(row.nice, 0);
});

test('simulateNiceWeight matches CFS table', () => {
  const w = simulateNiceWeight(0);
  assert.ok(w);
  assert.equal(w.weight, CFS_WEIGHT_TABLE[20].weight);
  assert.equal(w.nice, 20);
});

test('parsePamStack reads module lines', () => {
  const stack = parsePamStack('auth required pam_unix.so\naccount include system-auth\n');
  assert.equal(stack.entries.length, 2);
  assert.equal(stack.entries[0].module, 'pam_unix.so');
});

test('scoreSshdConfig flags password authentication', () => {
  const score = scoreSshdConfig(['PasswordAuthentication yes', 'PermitRootLogin yes']);
  assert.ok(score.findings.length >= 1);
  assert.ok(score.score < 100);
});

test('buildRiskScore aggregates warning features', () => {
  const risk = buildRiskScore([{
    features: {
      2: { status: 'warning', narrative: 'RT throttle', data: {}, recommendations: [] },
      29: { status: 'error', narrative: 'SSH weak', data: {}, recommendations: [] },
    },
  }]);
  assert.ok(risk.score >= 20);
  assert.ok(risk.drivers.length >= 1);
});

test('classifyWorkload detects memory pressure', () => {
  const w = classifyWorkload({ memPsi: 'some=0.12 avg10=0.05' });
  assert.equal(w.id, 'memory-pressure');
});

test('explainSnapshotNaturalLanguage matches narratives', () => {
  const out = explainSnapshotNaturalLanguage('throttle', {
    features: { 2: { status: 'warning', narrative: 'RT throttle observed', data: {}, recommendations: [] } },
  });
  assert.ok(out.hits.some(h => h.id === 2));
});

test('bpftrace library has at least 50 scripts', () => {
  assert.ok(BPFTRACE_SCRIPTS.length >= 50);
});

test('getLinuxDeepSnapshot returns feature map', async () => {
  const snap = await getLinuxDeepSnapshot();
  assert.ok(snap.timestamp);
  assert.ok(snap.catalog);
  assert.ok(Object.keys(snap.features ?? {}).length >= 100);
  assert.ok(snap.featureMeta?.length === 160);
});

test('listBySubsystem filters scheduling features', () => {
  const sched = listBySubsystem('scheduling');
  assert.ok(sched.length >= 8);
  assert.ok(sched.every(f => f.subsystem === 'scheduling'));
});

test('parseFindSuid counts every row rather than truncating the audit', async () => {
  // The 40-row cap used to live inside this parser, and both call sites used the
  // returned length as *the count*. That understated the finding on any machine
  // with more than 40 hits, and made feature 127's `> 80` warning threshold
  // unreachable — the SUID audit could never escalate, whatever it found.
  // Each call site slices its own display sample, so the parser must not.
  const { parseFindSuid } = await import('../branches/shared/linux-deep/hardening-shell-intelligence.js');
  const lines = Array.from({ length: 95 }, (_, i) => `  row ${i}  `);
  const rows = parseFindSuid(lines);
  assert.equal(rows.length, 95, 'parser must not truncate the count');
  assert.ok(rows.length > 80, 'the escalation threshold must be reachable');
  assert.equal(rows[0], 'row 0', 'rows are still trimmed');
});

test('parseFindSuid drops blank lines from find output', async () => {
  const { parseFindSuid } = await import('../branches/shared/linux-deep/hardening-shell-intelligence.js');
  assert.deepEqual(parseFindSuid(['a', '', '   ', 'b']), ['a', 'b']);
});
