import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { JsonDb } from '../branches/shared/storage/json-db.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { MockKernelInterface } from '../branches/shared/testing/kernel-interface.js';
import {
  getVerificationSpec,
  mapFixTypeToActionType,
  VERIFICATION_CONTRACTS,
  POSTCONDITION_KINDS,
} from '../branches/shared/verification/verification-contracts.js';
import {
  capturePreActionSnapshot,
  restoreFromPreSnapshot,
} from '../branches/shared/verification/pre-action-snapshot.js';
import {
  runVerification,
  evaluatePostcondition,
  STATUS,
} from '../branches/shared/verification/verification-runner.js';
import {
  badgeForVerification,
  renderBadge,
  renderVerificationWidget,
  BADGES,
} from '../branches/shared/verification/verification-badges.js';
import { SideEffectWatchdog } from '../branches/shared/verification/side-effect-watchdog.js';
import DeferredVerificationService from '../branches/shared/verification/deferred-verification.js';
import { ActionPipeline } from '../branches/shared/verification/action-pipeline.js';
import {
  diffSnapshots,
  renderDiffMarkdown,
} from '../branches/shared/snapshots/snapshot-diff-service.js';

async function tempDb() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-verif-'));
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

test('verification contracts cover expected kinds and set_swappiness', () => {
  assert.ok(POSTCONDITION_KINDS.includes('sysctl_equals'));
  assert.ok(POSTCONDITION_KINDS.includes('benchmark_delta'));
  const spec = getVerificationSpec('action.set_swappiness', {
    expected: '10',
    key: 'vm.swappiness',
  });
  assert.ok(spec);
  assert.equal(spec.rollbackOnFail, true);
  assert.equal(spec.postconditions[0].expected, '10');
  assert.ok(Object.keys(VERIFICATION_CONTRACTS).length >= 4);
});

test('mapFixTypeToActionType maps applySetting to swappiness contract', () => {
  const { actionType, spec } = mapFixTypeToActionType('applySetting', {
    key: 'vm.swappiness',
    value: '10',
  });
  assert.match(actionType, /sysctl|swappiness/);
  assert.ok(spec);
  assert.equal(spec.postconditions[0].kind, 'sysctl_equals');
});

test('pre-action snapshot captures sysctl and restore writes it back', async () => {
  const kernel = new MockKernelInterface({
    sysctl: { 'vm.swappiness': '60' },
    files: { '/proc/pressure/memory': 'some avg10=0.5 avg60=0.4 avg300=0.3 total=1\n' },
  });
  const snap = await capturePreActionSnapshot(
    { surface: ['vm.swappiness'] },
    { key: 'vm.swappiness' },
    kernel,
  );
  assert.equal(snap.values['vm.swappiness'], '60');
  kernel.sysctl['vm.swappiness'] = '10';
  const restored = await restoreFromPreSnapshot(snap, kernel);
  assert.equal(kernel.sysctl['vm.swappiness'], '60');
  assert.ok(restored.restored.some((r) => r.key === 'vm.swappiness'));
});

test('pre-action snapshot preserves a zero value instead of treating it as absent', async () => {
  const kernel = new MockKernelInterface();
  const snap = await capturePreActionSnapshot({ surface: [] }, { value: 0 }, kernel);
  assert.equal(snap.values.epp, 0);
});

test('JSON persistence rejects table traversal and filters non-record rows', async () => {
  const { db, dir } = await tempDb();
  await assert.rejects(db.insert('../escape', {}), /Invalid JSON table name/);
  await fs.writeFile(
    path.join(dir, 'action_log.json'),
    JSON.stringify([{ id: 'safe' }, null, ['not-a-row'], 42]),
  );
  assert.deepEqual(await db.readTable('action_log'), [{ id: 'safe' }]);
});

test('verification runner passes hard sysctl_equals', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const spec = getVerificationSpec('action.set_swappiness', {
    expected: '10',
    key: 'vm.swappiness',
  });
  // suppress soft kernel error check by empty dmesg
  const result = await runVerification(spec, { kernel, params: { value: '10' }, dmesgSince: [] });
  assert.equal(result.passed, true);
  assert.equal(result.badge, 'verified');
  assert.equal(result.hardFailures, 0);
});

test('verification runner fails when sysctl mismatches', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '60' } });
  const spec = getVerificationSpec('action.set_swappiness', {
    expected: '10',
    key: 'vm.swappiness',
  });
  const result = await runVerification(spec, { kernel, params: { value: '10' }, dmesgSince: [] });
  assert.equal(result.passed, false);
  assert.equal(result.badge, 'unverified');
  assert.ok(result.hardFailures >= 1);
});

test('evaluatePostcondition service_active', async () => {
  const kernel = new MockKernelInterface({
    commands: {
      'systemctl is-active zram-generator.service': { stdout: 'active\n', code: 0 },
    },
  });
  const r = await evaluatePostcondition(
    { kind: 'service_active', unit: 'zram-generator.service', expected: 'active', hard: true },
    { kernel, params: {} },
  );
  assert.equal(r.status, STATUS.PASS);
});

test('badges render and map deferred/stress', () => {
  assert.equal(badgeForVerification({ passed: true, badge: 'verified' }), 'verified');
  assert.equal(
    badgeForVerification({ passed: true, badge: 'verified' }, { deferred: true }),
    'pending',
  );
  assert.equal(
    badgeForVerification({ passed: true, badge: 'verified' }, { stressTested: true }),
    'stress_tested',
  );
  assert.match(renderBadge('verified'), /Verified/);
  const lines = renderVerificationWidget({
    results: [
      { status: 'pass', message: 'ok' },
      { status: 'partial', message: 'warn' },
    ],
    summary: 'done',
  });
  assert.ok(lines.some((l) => l.includes('✅')));
  assert.ok(BADGES.pending);
});

test('side-effect watchdog detects dmesg error', async () => {
  const kernel = new MockKernelInterface({
    dmesg: ['boot ok'],
    journal: [],
    files: {
      '/proc/pressure/cpu': 'some avg10=0.0 avg60=0.0 avg300=0.0 total=0\n',
      '/proc/pressure/memory': 'some avg10=0.0 avg60=0.0 avg300=0.0 total=0\n',
      '/proc/pressure/io': 'some avg10=0.0 avg60=0.0 avg300=0.0 total=0\n',
    },
  });
  const wd = new SideEffectWatchdog({ kernel, windowSec: 1, pollMs: 20 });
  const baseline = await wd.baseline();
  // inject after baseline (watchdog prefers kernel.dmesg array when present)
  kernel.pushDmesg('kernel: Out of memory: Kill process 123');
  let seen = null;
  const events = await wd.watch('test-action', {
    windowSec: 1,
    baseline,
    onSideEffect: (e) => {
      seen = e;
    },
  });
  assert.ok(events.length >= 1 || seen);
});

test('deferred verification enqueues and processes', async () => {
  const { db } = await tempDb();
  const kernel = new MockKernelInterface({
    sysctl: { 'vm.swappiness': '10' },
  });
  const deferred = new DeferredVerificationService({ db, kernel, stabiliseSec: 0 });
  const spec = getVerificationSpec('action.set_swappiness', {
    expected: '10',
    key: 'vm.swappiness',
  });
  assert.ok(spec);
  await deferred.enqueue({
    actionId: 'a1',
    actionType: 'action.set_swappiness',
    spec,
    preSnapshot: { capturedAt: Date.now(), values: {} },
    params: { value: '10' },
  });
  const pending = await deferred.listPending();
  assert.equal(pending.length, 1);
  const results = await deferred.processPending();
  assert.equal(results[0].status, 'passed');
});

test('action pipeline executes, verifies, and logs', async () => {
  const { db } = await tempDb();
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({
    sysctl: { 'vm.swappiness': '60' },
    files: { '/proc/pressure/memory': 'some avg10=0.1 avg60=0.1 avg300=0.1 total=1\n' },
  });
  const pipeline = new ActionPipeline({
    kernel,
    log,
    executeFn: async (fix) => {
      const key = fix.params?.key;
      if (typeof key !== 'string') throw new Error('Expected a string sysctl key');
      kernel.sysctl[key] = String(fix.params?.value);
      return { success: true };
    },
  });
  // shorten watchdog by using a contract without long waits — mock dmesg empty
  kernel.commands = {
    'dmesg --ctime --level=err,warn': { stdout: '', code: 0 },
    'journalctl -p err -n 50 --no-pager': { stdout: '', code: 0 },
  };
  const result = await pipeline.run(
    { type: 'applySetting', params: { key: 'vm.swappiness', value: '10', expected: '10' } },
    { userConfirmed: true },
  );
  assert.equal(kernel.sysctl['vm.swappiness'], '10');
  assert.ok(result.logId);
  const rows = await log.list({ limit: 5 });
  assert.equal(rows.length, 1);
  assert.ok(rows[0].verificationBadge);
});

test('action pipeline rolls back on hard verification failure', async () => {
  const { db } = await tempDb();
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({
    sysctl: { 'vm.swappiness': '60' },
    files: { '/proc/pressure/memory': 'some avg10=0.1 avg60=0.1 avg300=0.1 total=1\n' },
    commands: {
      'dmesg --ctime --level=err,warn': { stdout: '', code: 0 },
      'journalctl -p err -n 50 --no-pager': { stdout: '', code: 0 },
    },
  });
  const pipeline = new ActionPipeline({
    kernel,
    log,
    executeFn: async () => {
      // pretend apply succeeded but value never stuck
      return { success: true };
    },
  });
  const result = await pipeline.run(
    { type: 'applySetting', params: { key: 'vm.swappiness', value: '10', expected: '10' } },
    { userConfirmed: true },
  );
  assert.equal(result.success, false);
  assert.ok(result.rollback || result.verification?.passed === false);
});

test('snapshot diff reports sysctl and service changes', () => {
  const left = {
    id: '1',
    label: 'before',
    sysctl: { 'vm.swappiness': '60' },
    services: ['a.service', 'b.service'],
    modules: ['ext4'],
    packages: ['bash'],
    mounts: [{ device: '/dev/sda1', mount: '/', fstype: 'ext4' }],
    kernel: { release: '6.0', cmdline: 'quiet' },
  };
  const right = {
    id: '2',
    label: 'after',
    sysctl: { 'vm.swappiness': '10' },
    services: ['a.service', 'c.service'],
    modules: ['ext4', 'zram'],
    packages: ['bash', 'htop'],
    mounts: [{ device: '/dev/sda1', mount: '/', fstype: 'ext4' }],
    kernel: { release: '6.0', cmdline: 'quiet' },
  };
  const diff = diffSnapshots(left, right);
  assert.equal(diff.sysctl[0].after, '10');
  assert.deepEqual(diff.services.added, ['c.service']);
  assert.deepEqual(diff.services.removed, ['b.service']);
  assert.equal(diff.summary.sysctlChanges, 1);
  const md = renderDiffMarkdown(diff);
  assert.match(md, /vm\.swappiness/);
});

test('action log undoableEntries filters correctly', async () => {
  const { db } = await tempDb();
  const log = new ActionLogService({ db });
  await log.append({
    actionType: 'action.set_swappiness',
    target: 'vm.swappiness',
    outcome: 'success',
    preSnapshot: { values: { 'vm.swappiness': '60' } },
    verificationBadge: 'verified',
  });
  await log.append({
    actionType: 'action.fail',
    target: 'x',
    outcome: 'failure',
    preSnapshot: { values: {} },
  });
  const undoable = await log.undoableEntries();
  assert.equal(undoable.length, 1);
  assert.equal(undoable[0].actionType, 'action.set_swappiness');
});
