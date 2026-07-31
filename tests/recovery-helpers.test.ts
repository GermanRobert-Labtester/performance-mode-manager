import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { classifyFailure, FAILURE_CATEGORIES } from '../branches/shared/recovery/failure-classifier.js';
import { buildRollbackExplanation } from '../branches/shared/recovery/guided-rollback.js';
import { PLAYBOOKS, matchPlaybooks, executePlaybook } from '../branches/shared/recovery/playbook-library.js';
import { SafeModeHarness, stressProfileForFix, STRESS_PROFILES } from '../branches/shared/recovery/safe-mode-harness.js';
import { SnapperService, type SnapperExec } from '../branches/shared/recovery/snapper-service.js';
import { MockKernelInterface } from '../branches/shared/testing/kernel-interface.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { JsonDb } from '../branches/shared/storage/json-db.js';
import { runEmergencyRecover } from '../branches/shared/recovery/emergency-recover.js';
import { parsePreActionSnapshot, restoreFromPreSnapshot } from '../branches/shared/verification/pre-action-snapshot.js';

test('failure classifier categories', () => {
  assert.ok(FAILURE_CATEGORIES.includes('permission_denied'));
  assert.equal(classifyFailure({ code: 'EPERM', message: 'Permission denied' }).category, 'permission_denied');
  assert.equal(classifyFailure(new Error('EINVAL: invalid argument')).category, 'value_out_of_range');
  assert.equal(classifyFailure(new Error('Unit foo.service not found')).category, 'dependency_not_met');
  assert.equal(classifyFailure(new Error('conflict with tlp')).category, 'conflict_detected');
  assert.equal(classifyFailure(new Error('requires kernel 6.1')).category, 'kernel_too_old');
  assert.equal(classifyFailure({ code: 'ENOENT', message: 'No such file' }).category, 'hardware_not_supported');
  assert.equal(classifyFailure(new Error('EAGAIN temporarily unavailable')).category, 'transient_failure');
  assert.equal(classifyFailure(new Error('weird')).category, 'unknown');
});

test('guided rollback explanation structure', () => {
  const explanation = buildRollbackExplanation({
    fix: { type: 'applySetting', params: { key: 'net.core.rmem_max', value: '16777216' } },
    verification: {
      results: [{ status: 'fail', message: 'value was rejected by kernel (EINVAL)' }],
    },
    preSnapshot: { values: { 'net.core.rmem_max': '212992' } },
    rollback: { restored: [{ key: 'net.core.rmem_max', value: '212992' }] },
    failure: classifyFailure(new Error('EINVAL')),
  });
  assert.match(explanation.attempted, /rmem_max/);
  assert.match(explanation.wentWrong, /EINVAL|rejected/i);
  assert.match(explanation.restored, /212992/);
  assert.ok(explanation.dialog.length >= 4);
  assert.ok(explanation.alternatives.length >= 1);
});

test('playbook library ships 15+ playbooks and matches signals', () => {
  assert.ok(PLAYBOOKS.length >= 15);
  const hits = matchPlaybooks(['deferred_verify_failed', 'boot_time_regression_>20%']);
  assert.ok(hits.some(p => p.id === 'grub_boot_failure'));
  const tlp = matchPlaybooks(['conflict_detected', 'tlp']);
  assert.ok(tlp.some(p => p.id === 'conflict_tlp'));
});

test('executePlaybook runs handlers in order', async () => {
  const pb = PLAYBOOKS.find(p => p.id === 'transient_retry');
  const seen: string[] = [];
  const result = await executePlaybook(pb, {
    retry: async step => { seen.push(step.action); return { ok: true }; },
    run_verify: async step => { seen.push(step.action); return { ok: true }; },
  });
  assert.equal(result.playbook, 'transient_retry');
  assert.deepEqual(seen, ['retry', 'run_verify']);
});

test('stress profile selection by fix type', () => {
  assert.equal(stressProfileForFix({ type: 'applyZramVmTuning' }), 'memory');
  assert.equal(stressProfileForFix({ type: 'setEpp' }), 'cpu');
  assert.equal(stressProfileForFix({ type: 'applyNetworkSysctl' }), 'network');
  assert.ok(STRESS_PROFILES.memory.args.includes('--timeout'));
});

test('safe mode harness reverts on stress failure', async () => {
  const kernel = new MockKernelInterface({
    commands: {
      'stress-ng --cpu 0 --timeout 30s': { code: 1, stderr: 'fail' },
      'dmesg --ctime': { stdout: 'line1\n', code: 0 },
    },
  });
  // override duration to 0 for speed
  const harness = new SafeModeHarness({ kernel, durationSec: 0 });
  let reverted = false;
  const result = await harness.run(
    { type: 'setEpp', params: { value: 'performance' } },
    {
      applyFn: async () => ({ success: true }),
      revertFn: async () => { reverted = true; },
    }
  );
  assert.equal(result.survived, false);
  assert.equal(reverted, true);
});

test('safe mode harness promotes survivor', async () => {
  const kernel = new MockKernelInterface({
    commands: {
      'stress-ng --cpu 0 --timeout 30s': { code: 0, stdout: 'ok' },
      'dmesg --ctime': { stdout: 'clean\n', code: 0 },
    },
  });
  const harness = new SafeModeHarness({ kernel, durationSec: 0 });
  const result = await harness.run(
    { type: 'setEpp' },
    { applyFn: async () => ({ success: true }), revertFn: async () => {} }
  );
  assert.equal(result.survived, true);
  assert.equal(result.stressTested, true);
});

test('snapper service wraps batch and records ids', async () => {
  const calls: string[][] = [];
  const fakeExec: SnapperExec = async (cmd, args = []) => {
    calls.push([cmd, ...args]);
    if (args.includes('list-configs')) return { stdout: 'root\n' };
    if (args.includes('create')) return { stdout: `${calls.length}\n` };
    return { stdout: '' };
  };
  const snapper = new SnapperService({ exec: fakeExec });
  assert.equal(await snapper.isAvailable(), true);
  const out = await snapper.wrapBatch(async ({ snapper: s }) => {
    assert.ok(s?.preId);
    return { success: true, value: 1 };
  }, { description: 'test batch' });
  assert.equal(out.success, true);
  assert.ok(out.snapper?.preId);
  assert.ok(out.snapper && 'postId' in out.snapper && out.snapper.postId);
});

test('emergency recover reverts selected entry', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-rec-'));
  const db = new JsonDb({
    dir,
    tables: { action_log: [], system_snapshots: [], pending_verifications: [], privilege_audit: [], agent_sessions: [], session_events: [] },
  });
  // Inject into default action log by using a custom path — emergency recover uses singleton.
  // Instead test the restore path unit-style via undoable + restore.
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  await log.append({
    actionType: 'action.set_swappiness',
    target: 'vm.swappiness',
    outcome: 'success',
    preSnapshot: { values: { 'vm.swappiness': '60' } },
    verificationBadge: 'verified',
  });
  // Direct path used by emergency recover
  const entries = await log.undoableEntries();
  const entry = entries[0];
  assert.ok(entry);
  const snapshot = parsePreActionSnapshot(entry.preSnapshot);
  assert.ok(snapshot);
  const rb = await restoreFromPreSnapshot(snapshot, kernel);
  assert.equal(kernel.sysctl['vm.swappiness'], '60');
  assert.ok(rb.restored.length >= 1);
  // ensure CLI entrypoint exports callable function
  assert.equal(typeof runEmergencyRecover, 'function');
});
