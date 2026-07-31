import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { JsonDb } from '../branches/shared/storage/json-db.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { AgentSessionTracker } from '../branches/shared/audit/agent-session-tracker.js';
import StaticAnalysisGate from '../branches/shared/audit/static-analysis-gate.js';
import {
  checkProperty,
  createRng,
  genInt,
  SYSTEM_ACTION_INVARIANTS,
  checkSwappinessInvariant,
} from '../branches/shared/audit/property-test-harness.js';
import InvariantMonitor, { DEFAULT_INVARIANTS } from '../branches/shared/audit/invariant-monitor.js';
import { PrivilegeAuditTrail } from '../branches/shared/audit/privilege-audit.js';
import {
  generateBugReport,
  classifyFixCategory,
  renderBugReportMarkdown,
} from '../branches/shared/audit/bug-report-generator.js';
import { stableStringify, stripVolatile, assertGolden } from '../branches/shared/audit/golden-snapshots.js';
import { MockKernelInterface, RealKernelInterface } from '../branches/shared/testing/kernel-interface.js';
import { SystemSnapshotService } from '../branches/shared/snapshots/system-snapshot-service.js';

async function tempDb() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-audit-'));
  const db = new JsonDb({
    dir,
    tables: {
      action_log: [],
      system_snapshots: [],
      pending_verifications: [],
      privilege_audit: [],
      agent_sessions: [],
      session_events: [],
    },
  });
  await db.init();
  return { db, dir };
}

test('json-db insert query update', async () => {
  const { db } = await tempDb();
  await db.insert('action_log', { id: '1', v: 1 });
  await db.insert('action_log', { id: '2', v: 2 });
  const rows = await db.query('action_log', r => typeof r.v === 'number' && r.v > 1);
  assert.equal(rows.length, 1);
  await db.update('action_log', r => r.id === '1', { v: 9 });
  const all = await db.readTable('action_log');
  const updated = all.find(r => r.id === '1');
  assert.ok(updated);
  assert.equal(updated.v, 9);
});

test('agent session tracker start/end produces diff summary', async () => {
  const { db } = await tempDb();
  const snapshots = new SystemSnapshotService({ db });
  // Avoid heavy real package listing in unit tests by monkey-patching capture
  snapshots.capture = async ({ label = 'snapshot' } = {}) => {
    const id = `${Date.now()}-${label}`;
    const snap = {
      id,
      label,
      capturedAt: Date.now(),
      sysctl: { 'vm.swappiness': label.includes('start') ? '60' : '10' },
      services: ['a.service'],
      modules: [],
      packages: [],
      mounts: [],
      kernel: { release: '6.0', cmdline: 'quiet' },
      dimensions: ['sysctl', 'services', 'kernel', 'mounts', 'modules', 'packages'],
    };
    await db.insert('system_snapshots', snap);
    return snap;
  };
  const tracker = new AgentSessionTracker({ db, snapshots });
  const session = await tracker.startSession({ agent: 'grok', label: 'test' });
  assert.equal(session.status, 'active');
  const end = await tracker.endSession(session.id);
  assert.equal(end.success, true);
  assert.ok(end.systemDiff?.summary);
  const active = await tracker.activeSessions();
  assert.equal(active.length, 0);
});

test('static analysis gate detects lint suppressions', () => {
  const gate = new StaticAnalysisGate();
  const hits = gate.detectSuppressions('const x = 1;\n// eslint-disable-next-line no-unused-vars\nconst y = 2;\n', 'foo.js');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].requiresHumanReview, true);
  assert.equal(gate.detectSuppressions('const ok = 1;', 'bar.js').length, 0);
});

test('static analysis gate syntax-checks a real file', async () => {
  const gate = new StaticAnalysisGate({ cwd: process.cwd() });
  const result = await gate.checkFile('branches/shared/audit/property-test-harness.ts');
  assert.equal(result.ok, true);
  assert.ok(gate.panelState().summary);
});

test('property harness finds counterexamples and validates swappiness invariant', async () => {
  const rng = createRng(1);
  assert.ok(genInt(rng, 0, 10) <= 10);

  const fail = await checkProperty({
    name: 'always_false',
    iterations: 5,
    seed: 2,
    generator: () => 42,
    property: () => false,
  });
  assert.equal(fail.passed, false);
  assert.equal('counterexample' in fail ? fail.counterexample : undefined, 42);

  const pass = await checkProperty({
    name: 'swappiness_range_check',
    iterations: 50,
    seed: 7,
    generator: r => genInt(r, 0, 100),
    property: v => SYSTEM_ACTION_INVARIANTS.swappinessInRange(v),
  });
  assert.equal(pass.passed, true);

  assert.equal(SYSTEM_ACTION_INVARIANTS.eppAllowed('performance'), true);
  assert.equal(SYSTEM_ACTION_INVARIANTS.eppAllowed('turbo'), false);

  const sw = await checkSwappinessInvariant({ iterations: 30, seed: 3 });
  assert.equal(sw.passed, true);
});

test('invariant monitor flags missing badges and pauses on CRITICAL', async () => {
  const { db } = await tempDb();
  const log = new ActionLogService({ db });
  await log.append({
    actionType: 'action.x',
    target: 't',
    outcome: 'success',
    userConfirmed: false,
    autoApplied: true,
  });
  // Force empty badge
  const rows = await db.readTable('action_log');
  delete rows[0].verificationBadge;
  await db.writeTable('action_log', rows);

  const violations = [];
  const mon = new InvariantMonitor({
    log,
    intervalMs: 60_000,
    onViolation: v => violations.push(v),
    invariants: DEFAULT_INVARIANTS.filter(i => i.id === 'verification_or_pending' || i.id === 'no_silent_privilege'),
  });
  const run = await mon.runOnce();
  assert.ok('results' in run && run.results.some(r => !r.ok));
  assert.ok(violations.length >= 1);
  assert.equal(mon.paused, true);
  mon.acknowledge();
  assert.equal(mon.paused, false);
  mon.stop();
});

test('privilege audit trail records wrap success and failure', async () => {
  const { db } = await tempDb();
  const trail = new PrivilegeAuditTrail({ db });
  await trail.wrap(async () => ({ success: true, code: 0 }), {
    command: 'pkexec',
    args: ['sysctl', '-w', 'vm.swappiness=10'],
    reason: 'apply swappiness',
    requestedBy: 'user',
  });
  await assert.rejects(
    trail.wrap(async () => {
      const e = Object.assign(new Error('Permission denied'), { code: 'EPERM' });
      throw e;
    }, { command: 'pkexec', args: ['true'], reason: 'fail path' })
  );
  const summary = await trail.summary();
  assert.equal(summary.total, 2);
  assert.equal(summary.granted, 1);
  assert.equal(summary.denied, 1);
});

test('bug report generator classifies and writes markdown', async () => {
  assert.equal(classifyFixCategory({ message: 'value out of range for swappiness' }), 'missing_bounds_check');
  assert.equal(classifyFixCategory({ message: 'EPERM privilege' }), 'privilege_bypass');
  assert.equal(classifyFixCategory({ message: 'off-by-one index' }), 'off-by-one');

  const bugDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-bugs-'));
  const { report, markdown, path: written } = await generateBugReport({
    name: 'swappiness_out_of_range',
    testName: 'property.swappiness',
    message: 'value 150 out of range',
    counterexample: 150,
    minimised: 101,
    stack: 'Error\n  at foo.js:1',
  }, { bugDir, write: true });

  assert.equal(report.fixCategory, 'missing_bounds_check');
  assert.match(markdown, /Bug Report/);
  assert.match(markdown ?? '', /101/);
  assert.ok(written);
  const disk = await fs.readFile(written, 'utf8');
  assert.equal(disk, markdown);
  assert.match(renderBugReportMarkdown(report), /Suggested next step/);
});

test('golden snapshot stable stringify and stripVolatile', async () => {
  const a = stableStringify({ b: 1, a: 2 });
  const b = stableStringify({ a: 2, b: 1 });
  assert.equal(a, b);
  const stripped = stripVolatile({ id: 'x', capturedAt: 1, keep: true });
  assert.deepEqual(stripped, { keep: true });

  const goldenDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-gold-'));
  const goldPath = path.join(goldenDir, 'sample.json');
  const first = await assertGolden({ hello: 'world' }, goldPath, { update: true });
  assert.ok(first.updated || first.created);
  const second = await assertGolden({ hello: 'world' }, goldPath);
  assert.ok(second.matched);
});

test('MockKernelInterface injects failures and RealKernelInterface exists', async () => {
  const mock = new MockKernelInterface({
    sysctl: { 'vm.swappiness': '60' },
    errors: { 'write:vm.swappiness': Object.assign(new Error('EPERM'), { code: 'EPERM' }) },
  });
  assert.equal(await mock.readSysctl('vm.swappiness'), '60');
  await assert.rejects(() => mock.writeSysctl('vm.swappiness', '10'));
  mock.pushDmesg('error: oops');
  assert.equal(mock.dmesg.length, 1);
  assert.ok(new RealKernelInterface());
});
