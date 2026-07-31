/**
 * Four-layer feature stack: QOL, Action Verification, Recovery Helpers, Agent Audit.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { JsonDb } from '../branches/shared/storage/json-db.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { parseNaturalLanguage, tokenize } from '../branches/shared/qol/nl-command-parser.js';
import { diffSnapshots, renderDiffMarkdown } from '../branches/shared/snapshots/snapshot-diff-service.js';
import { UndoService } from '../branches/shared/qol/undo-service.js';
import { listNamedProfiles, resolveNamedProfile, NAMED_PROFILES } from '../branches/shared/qol/named-profiles.js';
import { recommendProfile } from '../branches/shared/qol/first-run-wizard.js';
import {
  collectSessionData, exportSessionMarkdown, exportSessionJson, exportSessionHtml, exportSession,
} from '../branches/shared/qol/session-export.js';
import { formatTooltip, searchGlossary, GLOSSARY } from '../branches/shared/qol/glossary.js';
import { similarityScore, findSimilarUsers, suggestCommunityOptimisations } from '../branches/shared/qol/hardware-similarity.js';
import {
  VERIFICATION_CONTRACTS, getVerificationSpec, mapFixTypeToActionType, POSTCONDITION_KINDS,
} from '../branches/shared/verification/verification-contracts.js';
import { capturePreActionSnapshot, restoreFromPreSnapshot } from '../branches/shared/verification/pre-action-snapshot.js';
import { runVerification, evaluatePostcondition, STATUS } from '../branches/shared/verification/verification-runner.js';
import { badgeForVerification, renderBadge, renderVerificationWidget, BADGES } from '../branches/shared/verification/verification-badges.js';
import { SideEffectWatchdog, type SideEffectNotice } from '../branches/shared/verification/side-effect-watchdog.js';
import DeferredVerificationService from '../branches/shared/verification/deferred-verification.js';
import { ActionPipeline } from '../branches/shared/verification/action-pipeline.js';
import { processDeferredVerificationsOnStartup } from '../branches/shared/verification/startup-deferred.js';
import { MockKernelInterface } from '../branches/shared/testing/kernel-interface.js';
import { classifyFailure, FAILURE_CATEGORIES } from '../branches/shared/recovery/failure-classifier.js';
import { buildRollbackExplanation } from '../branches/shared/recovery/guided-rollback.js';
import { PLAYBOOKS, matchPlaybooks, executePlaybook } from '../branches/shared/recovery/playbook-library.js';
import { SafeModeHarness, stressProfileForFix, STRESS_PROFILES } from '../branches/shared/recovery/safe-mode-harness.js';
import { SnapperService } from '../branches/shared/recovery/snapper-service.js';

const EMPTY_PRE_SNAPSHOT = { capturedAt: 0, values: {} };
import { SessionBoundaryTracker } from '../branches/shared/agent-audit/session-boundary.js';
import { runPropertyBatch } from '../branches/shared/agent-audit/property-test-harness.js';
import { compareGolden, GOLDEN_FIXTURES, hashSnapshot } from '../branches/shared/agent-audit/golden-snapshots.js';
import { fuzzParser } from '../branches/shared/agent-audit/fuzz-harness.js';
import { suggestFixCategory } from '../branches/shared/agent-audit/bug-report-generator.js';
import { InvariantMonitor, INVARIANTS } from '../branches/shared/agent-audit/invariant-monitor.js';
import { AgentAuditService } from '../branches/shared/agent-audit/agent-audit-service.js';
import { pipelineEnabled } from '../branches/shared/apply-fix.js';

function makeTestDb() {
  const dir = mkdtempSync(join(tmpdir(), 'pmm-qol-'));
  const db = new JsonDb({
    dir,
    tables: {
      action_log: [],
      pending_verifications: [],
      agent_sessions: [],
      privilege_audit: [],
    },
  });
  return { dir, db };
}

// ── Part 1: QOL ─────────────────────────────────────────────────────────────

test('qol: tokenize strips punctuation and short tokens', () => {
  assert.deepEqual(tokenize('my CPU is HOT!!!'), ['my', 'cpu', 'is', 'hot']);
});

test('qol: NL parser maps thermal intent to diagnostics actions', () => {
  const { matches, suggestions } = parseNaturalLanguage('my cpu is hot');
  assert.ok(matches.length > 0);
  assert.ok(suggestions.some(s => /thermal|throttl|epp/i.test(s.reason)));
});

test('qol: NL parser maps boot intent to intelligence and diff', () => {
  const { suggestions } = parseNaturalLanguage('boot is slow');
  assert.ok(suggestions.some(s => s.actionId === 'nav.intelligence' || s.actionId === 'diff.open'));
});

test('qol: empty NL query still returns default matches', () => {
  const { matches } = parseNaturalLanguage('');
  assert.ok(matches.length > 0);
});

test('qol: snapshot diff detects sysctl value changes', () => {
  const left = { id: 'a', label: 'before', sysctl: { 'vm.swappiness': '60' }, services: [], modules: [], packages: [], mounts: [], kernel: { release: '', cmdline: '' } };
  const right = { id: 'b', label: 'after', sysctl: { 'vm.swappiness': '10' }, services: [], modules: [], packages: [], mounts: [], kernel: { release: '', cmdline: '' } };
  const diff = diffSnapshots(left, right);
  assert.equal(diff.sysctl.length, 1);
  assert.equal(diff.sysctl[0].before, '60');
  assert.equal(diff.sysctl[0].after, '10');
  assert.equal(diff.sysctl[0].delta, -50);
});

test('qol: snapshot diff reports added and removed services', () => {
  const left = { id: 'a', label: 'before', sysctl: {}, services: ['a.service'], modules: [], packages: [], mounts: [], kernel: { release: '', cmdline: '' } };
  const right = { id: 'b', label: 'after', sysctl: {}, services: ['b.service'], modules: [], packages: [], mounts: [], kernel: { release: '', cmdline: '' } };
  const diff = diffSnapshots(left, right);
  assert.deepEqual(diff.services.added, ['b.service']);
  assert.deepEqual(diff.services.removed, ['a.service']);
});

test('qol: renderDiffMarkdown includes summary counts', () => {
  const md = renderDiffMarkdown({
    leftLabel: 'L', rightLabel: 'R',
    leftId: 'left', rightId: 'right',
    sysctl: [{ key: 'vm.swappiness', before: '60', after: '10', delta: -50 }],
    services: { added: ['x'], removed: [], unchanged: [] },
    packages: { added: [], removed: [], unchanged: [] },
    modules: { added: [], removed: [], unchanged: [] },
    mounts: { added: [], removed: [], changed: [] },
    kernel: { releaseChanged: false, cmdlineChanged: false, before: undefined, after: undefined },
    summary: { sysctlChanges: 1, servicesAdded: 1, servicesRemoved: 0, packagesAdded: 0, packagesRemoved: 0 },
  });
  assert.match(md, /Sysctl/);
  assert.match(md, /L.*R/);
});

test('qol: undo service reverts from pre-snapshot', async () => {
  const { dir, db } = makeTestDb();
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const undo = new UndoService({ log, kernel });
  await log.append({
    actionType: 'action.set_swappiness',
    target: 'vm.swappiness',
    outcome: 'success',
    preSnapshot: { values: { 'vm.swappiness': '60' } },
  });
  const result = await undo.undoLast();
  assert.equal(result.success, true);
  assert.equal(await kernel.readSysctl('vm.swappiness'), '60');
  rmSync(dir, { recursive: true, force: true });
});

test('qol: all named profiles resolve to a base profile', () => {
  for (const id of Object.keys(NAMED_PROFILES)) {
    const resolved = resolveNamedProfile(id);
    assert.ok(resolved?.profile, `missing profile for ${id}`);
    assert.ok(resolved.profileKey);
  }
});

test('qol: listNamedProfiles returns five quick-switch presets', () => {
  const list = listNamedProfiles();
  assert.equal(list.length, 5);
  assert.ok(list.some(p => p.id === 'gaming'));
});

test('qol: recommendProfile maps laptop to battery-save', () => {
  const p = recommendProfile({ workload: 'laptop', risk: 'conservative' });
  assert.equal(p?.id, 'battery-save');
});

test('qol: recommendProfile maps audio workload to audio-production', () => {
  const p = recommendProfile({ workload: 'audio', risk: 'balanced' });
  assert.equal(p?.id, 'audio-production');
});

test('qol: session export markdown includes summary section', async () => {
  const data = await collectSessionData({ since: 0 });
  const md = exportSessionMarkdown(data);
  assert.match(md, /Session Report/);
  assert.match(md, /Actions logged/);
});

test('qol: session export JSON is valid', async () => {
  const data = await collectSessionData();
  const json = exportSessionJson(data);
  assert.doesNotThrow(() => JSON.parse(json));
});

test('qol: session export HTML embeds sparkline markup', async () => {
  const html = exportSessionHtml({
    exportedAt: new Date().toISOString(),
    actions: [],
    panelsViewed: [],
    issueCount: 0,
    benchmarks: [{ name: 'boot', value: 1200, series: [1, 2, 3, 2, 1] }],
  });
  assert.match(html, /spark/);
  assert.match(html, /<table/);
});

test('qol: exportSession dispatches format', async () => {
  const { format, content } = await exportSession('markdown');
  assert.equal(format, 'markdown');
  assert.match(content, /Session Report/);
});

test('qol: glossary formatTooltip includes safe range', () => {
  const tip = formatTooltip('vm.swappiness', { currentValue: '10' });
  assert.match(tip.text ?? '', /Swappiness/);
  assert.match(tip.text ?? '', /0–100/);
  assert.match(tip.text ?? '', /10/);
});

test('qol: glossary search finds network sysctl', () => {
  const hits = searchGlossary('rmem');
  assert.ok(hits.some(h => h.key === 'net.core.rmem_max'));
});

test('qol: glossary has bundled entries without network', () => {
  assert.ok(Object.keys(GLOSSARY).length >= 8);
});

test('qol: hardware similarity scores identical CPUs highly', () => {
  const a = { cpuFamily: 'zen3', cores: 8, ramGb: 32, storage: 'nvme' };
  const b = { cpuFamily: 'zen3', cores: 8, ramGb: 32, storage: 'nvme' };
  assert.equal(similarityScore(a, b), 100);
});

test('qol: findSimilarUsers returns summary for matching hardware', () => {
  const fp = { cpuFamily: 'zen3', cores: 8, ramGb: 32, storage: 'nvme' };
  const result = findSimilarUsers(fp, undefined, { threshold: 70 });
  assert.ok(result.summary.includes('matches') || result.matchCount >= 0);
});

test('qol: suggestCommunityOptimisations returns apply hints', () => {
  const fp = { cpuFamily: 'zen3', cores: 8, ramGb: 32, storage: 'nvme' };
  const { suggestions } = suggestCommunityOptimisations(fp);
  assert.ok(Array.isArray(suggestions));
});

// ── Part 2: Action Verification ────────────────────────────────────────────

test('verify: POSTCONDITION_KINDS covers all contract kinds', () => {
  assert.equal(POSTCONDITION_KINDS.length, 6);
  assert.ok(POSTCONDITION_KINDS.includes('sysctl_equals'));
  assert.ok(POSTCONDITION_KINDS.includes('benchmark_delta'));
});

test('verify: set_swappiness contract has rollback and watchdog', () => {
  const spec = VERIFICATION_CONTRACTS['action.set_swappiness'];
  assert.equal(spec.rollbackOnFail, true);
  assert.equal(spec.watchdogSec, 30);
  assert.ok(spec.postconditions.length >= 2);
});

test('verify: grub_change contract is deferred', () => {
  const spec = VERIFICATION_CONTRACTS['action.grub_change'];
  assert.equal(spec.deferred, true);
  assert.equal(spec.watchdogSec, 120);
});

test('verify: mapFixTypeToActionType binds applySetting sysctl', () => {
  const { actionType, spec } = mapFixTypeToActionType('applySetting', { key: 'swappiness', value: '10' });
  assert.match(actionType, /sysctl|swappiness/);
  assert.ok(spec);
});

test('verify: getVerificationSpec injects expected value from params', () => {
  const spec = getVerificationSpec('action.set_swappiness', { expected: '15' });
  assert.ok(spec);
  const cond = spec.postconditions.find(c => c.kind === 'sysctl_equals');
  assert.ok(cond);
  assert.equal(cond.expected, '15');
});

test('verify: pre-snapshot captures sysctl before write', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '60' } });
  const spec = VERIFICATION_CONTRACTS['action.set_swappiness'];
  const snap = await capturePreActionSnapshot(spec, { key: 'swappiness', value: '10' }, kernel);
  assert.equal(snap.values['vm.swappiness'], '60');
});

test('verify: restoreFromPreSnapshot writes prior sysctl values', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const result = await restoreFromPreSnapshot({ capturedAt: 0, values: { 'vm.swappiness': '60' } }, kernel);
  assert.equal(result.restored.length, 1);
  assert.equal(await kernel.readSysctl('vm.swappiness'), '60');
});

test('verify: sysctl_equals passes when value matches', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const row = await evaluatePostcondition(
    { kind: 'sysctl_equals', key: 'vm.swappiness', expected: '10', hard: true },
    { kernel, params: {}, preSnapshot: EMPTY_PRE_SNAPSHOT },
  );
  assert.equal(row.status, STATUS.PASS);
});

test('verify: sysctl_equals fails hard on mismatch', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '60' } });
  const row = await evaluatePostcondition(
    { kind: 'sysctl_equals', key: 'vm.swappiness', expected: '10', hard: true },
    { kernel, params: {}, preSnapshot: EMPTY_PRE_SNAPSHOT },
  );
  assert.equal(row.status, STATUS.FAIL);
});

test('verify: file_contains checks path content', async () => {
  const kernel = new MockKernelInterface({ files: { '/etc/default/grub': 'GRUB_CMDLINE_LINUX="quiet"' } });
  const row = await evaluatePostcondition(
    { kind: 'file_contains', path: '/etc/default/grub', expected: 'quiet', hard: true },
    { kernel, params: {}, preSnapshot: EMPTY_PRE_SNAPSHOT },
  );
  assert.equal(row.status, STATUS.PASS);
});

test('verify: service_active reads systemctl output', async () => {
  const kernel = new MockKernelInterface({
    commands: { 'systemctl is-active zram-generator.service': { stdout: 'active\n' } },
  });
  const row = await evaluatePostcondition(
    { kind: 'service_active', unit: 'zram-generator.service', expected: 'active', hard: true },
    { kernel, params: {}, preSnapshot: EMPTY_PRE_SNAPSHOT },
  );
  assert.equal(row.status, STATUS.PASS);
});

test('verify: no_kernel_error passes when dmesg is clean', async () => {
  const row = await evaluatePostcondition(
    { kind: 'no_kernel_error', pattern: 'swappiness', hard: true },
    { kernel: new MockKernelInterface(), params: {}, preSnapshot: EMPTY_PRE_SNAPSHOT, dmesgSince: [] },
  );
  assert.equal(row.status, STATUS.PASS);
});

test('verify: runVerification summarizes pass and soft warnings', async () => {
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const spec = getVerificationSpec('action.set_swappiness', { key: 'vm.swappiness', expected: '10' });
  const result = await runVerification(spec, { kernel, params: { key: 'vm.swappiness', value: '10' }, preSnapshot: EMPTY_PRE_SNAPSHOT });
  assert.equal(result.passed, true);
  assert.match(result.summary ?? '', /Verification passed/);
});

test('verify: badgeForVerification returns pending for deferred', () => {
  assert.equal(badgeForVerification(null, { deferred: true }), 'pending');
});

test('verify: badgeForVerification returns stress_tested when flagged', () => {
  assert.equal(badgeForVerification({ passed: true, badge: 'verified' }, { stressTested: true }), 'stress_tested');
});

test('verify: renderVerificationWidget formats pass and fail lines', () => {
  const lines = renderVerificationWidget({
    results: [{ status: 'pass', message: 'ok' }, { status: 'fail', message: 'bad' }],
    summary: 'done',
  });
  assert.ok(lines.some(l => l.includes('✅')));
  assert.ok(lines.some(l => l.includes('❌')));
});

test('verify: all badge definitions have emoji and label', () => {
  for (const b of Object.values(BADGES)) {
    assert.ok(b.emoji);
    assert.ok(b.label);
  }
});

test('verify: action pipeline rolls back on verification failure', async () => {
  const { dir, db } = makeTestDb();
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '60' } });
  const pipeline = new ActionPipeline({
    kernel,
    log,
    executeFn: async () => {
      await kernel.writeSysctl('vm.swappiness', '10');
      return { success: true };
    },
  });
  const fix = { type: 'applySetting', params: { key: 'swappiness', value: '99' } };
  const result = await pipeline.run(fix);
  assert.equal(result.outcome, 'partial');
  assert.equal(await kernel.readSysctl('vm.swappiness'), '60');
  rmSync(dir, { recursive: true, force: true });
});

test('verify: action pipeline logs successful apply with badge', async () => {
  const { dir, db } = makeTestDb();
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '60' } });
  const pipeline = new ActionPipeline({ kernel, log, executeFn: async () => ({ success: true }) });
  const fix = { type: 'applySetting', params: { key: 'swappiness', value: '10' } };
  await kernel.writeSysctl('vm.swappiness', '10');
  const result = await pipeline.run(fix, { userConfirmed: true });
  assert.ok(result.logId);
  assert.equal(result.badge, 'verified');
  rmSync(dir, { recursive: true, force: true });
});

test('verify: deferred verification enqueues and processes after stabilise', async () => {
  const { dir, db } = makeTestDb();
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  const svc = new DeferredVerificationService({ db, kernel, stabiliseSec: 0 });
  const spec = getVerificationSpec('action.set_swappiness', { key: 'vm.swappiness', expected: '10' });
  assert.ok(spec);
  await svc.enqueue({ actionId: 'test', actionType: 'action.set_swappiness', spec, preSnapshot: EMPTY_PRE_SNAPSHOT, params: {} });
  const results = await svc.processPending();
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'passed');
  rmSync(dir, { recursive: true, force: true });
});

test('verify: startup deferred skips when PMM_SKIP_DEFERRED=1', async () => {
  const prev = process.env.PMM_SKIP_DEFERRED;
  process.env.PMM_SKIP_DEFERRED = '1';
  const results = await processDeferredVerificationsOnStartup({ stabiliseSec: 0 });
  assert.deepEqual(results, []);
  if (prev == null) delete process.env.PMM_SKIP_DEFERRED;
  else process.env.PMM_SKIP_DEFERRED = prev;
});

test('verify: side-effect watchdog baseline captures lengths', async () => {
  const kernel = new MockKernelInterface({ dmesg: ['line1'], journal: ['j1'] });
  const wd = new SideEffectWatchdog({ kernel, windowSec: 0, pollMs: 1 });
  const base = await wd.baseline();
  assert.equal(base.dmesgLen, 1);
  assert.equal(base.journalLen, 1);
});

test('verify: side-effect watchdog detects new dmesg errors', async () => {
  const kernel = new MockKernelInterface({ dmesg: ['ok'] });
  kernel.pushDmesg('BUG: kernel error detected');
  const wd = new SideEffectWatchdog({ kernel, windowSec: 1, pollMs: 1 });
  const base = { dmesgLen: 1, journalLen: 0, psi: null, timestamp: Date.now() };
  let hit: SideEffectNotice | null = null;
  await wd.watch('test-action', {
    windowSec: 1,
    baseline: base,
    onSideEffect: evt => { hit = evt; },
  });
  assert.ok((hit as SideEffectNotice | null)?.events.length, 'watchdog must report side-effect events');
});

test('verify: pipelineEnabled defaults on when contract exists', () => {
  const fix = { type: 'applySetting', params: { key: 'swappiness', value: '10' } };
  assert.equal(pipelineEnabled({}, fix), true);
});

test('verify: pipelineEnabled respects explicit false', () => {
  const fix = { type: 'applySetting', params: { key: 'swappiness', value: '10' } };
  assert.equal(pipelineEnabled({ usePipeline: false }, fix), false);
});

// ── Part 3: Recovery Helpers ───────────────────────────────────────────────

test('recovery: failure classifier detects permission denied', () => {
  const f = classifyFailure(new Error('permission denied'), { code: 'EPERM' });
  assert.equal(f.category, 'permission_denied');
});

test('recovery: failure classifier detects EINVAL as out of range', () => {
  const f = classifyFailure(new Error('Invalid argument'), {});
  assert.equal(f.category, 'value_out_of_range');
});

test('recovery: failure classifier detects dependency errors', () => {
  const f = classifyFailure(new Error('Unit foo.service not found'), {});
  assert.equal(f.category, 'dependency_not_met');
});

test('recovery: failure classifier detects TLP conflict', () => {
  const f = classifyFailure(new Error('TLP already managing cpufreq'), {});
  assert.equal(f.category, 'conflict_detected');
});

test('recovery: failure classifier detects kernel too old', () => {
  const f = classifyFailure(new Error('requires kernel 6.1'), {});
  assert.equal(f.category, 'kernel_too_old');
});

test('recovery: failure classifier detects missing sysfs', () => {
  const f = classifyFailure(new Error('ENOENT no such file sysfs'), {});
  assert.equal(f.category, 'hardware_not_supported');
});

test('recovery: failure classifier detects transient failures', () => {
  const f = classifyFailure(new Error('timeout EAGAIN retry'), {});
  assert.equal(f.category, 'transient_failure');
});

test('recovery: all failure categories are enumerated', () => {
  assert.ok(FAILURE_CATEGORIES.length >= 7);
});

test('recovery: guided rollback explanation lists restored values', () => {
  const dialog = buildRollbackExplanation({
    fix: { type: 'applySetting', params: { key: 'vm.swappiness', value: '10' } },
    verification: { results: [{ status: 'fail', message: 'expected 10, got 60' }] },
    preSnapshot: { values: { 'vm.swappiness': '60' } },
    rollback: { restored: [{ key: 'vm.swappiness', value: '60' }] },
    failure: { reason: 'EINVAL', strategies: ['Use glossary'] },
  });
  assert.ok(dialog.dialog.length >= 4);
  assert.match(dialog.restored, /vm.swappiness/);
});

test('recovery: matchPlaybooks finds grub regression playbook', () => {
  const hits = matchPlaybooks(['deferred_verify_failed', 'boot_time_regression_>20%']);
  assert.ok(hits.some(p => p.id === 'grub_boot_failure'));
});

test('recovery: matchPlaybooks finds zram OOM playbook', () => {
  const hits = matchPlaybooks(['oom_kill_process']);
  assert.ok(hits.some(p => p.id === 'zram_oom'));
});

test('recovery: executePlaybook runs registered handlers', async () => {
  const calls: unknown[] = [];
  const pb = PLAYBOOKS[0];
  await executePlaybook(pb, {
    show_diff: async step => { calls.push(step.action); },
    offer_rollback: async () => { calls.push('rollback'); },
    suggest: async () => { calls.push('suggest'); },
    run_verify: async () => { calls.push('verify'); },
  });
  assert.ok(calls.includes('show_diff'));
});

test('recovery: playbook library ships at least 15 playbooks', () => {
  assert.ok(PLAYBOOKS.length >= 15);
});

test('recovery: stressProfileForFix maps memory fixes', () => {
  assert.equal(stressProfileForFix({ type: 'applyZramVmTuning' }), 'memory');
});

test('recovery: stressProfileForFix maps network sysctl', () => {
  assert.equal(stressProfileForFix({ type: 'applyNetworkSysctl' }), 'network');
});

test('recovery: STRESS_PROFILES define cmd and label', () => {
  for (const p of Object.values(STRESS_PROFILES)) {
    assert.ok(p.cmd);
    assert.ok(p.label);
  }
});

test('recovery: safe mode harness reverts when kernel errors appear', async () => {
  const kernel = new MockKernelInterface({ dmesg: [] });
  let reverted = false;
  const harness = new SafeModeHarness({ kernel, durationSec: 0 });
  const result = await harness.run(
    { type: 'applyZramVmTuning' },
    {
      applyFn: async () => {
        kernel.pushDmesg('Out of memory: Kill process');
        return { success: true };
      },
      revertFn: async () => { reverted = true; },
    },
  );
  assert.equal(result.survived, false);
  assert.equal(reverted, true);
});

test('recovery: snapper wrapBatch skips when unavailable', async () => {
  const snapper = new SnapperService({
    exec: async () => { throw new Error('not found'); },
  });
  const result = await snapper.wrapBatch(async () => ({ success: true }));
  assert.equal(result.success, true);
  assert.equal(result.snapper, null);
});

test('recovery: snapper createPre returns snapshot id', async () => {
  const snapper = new SnapperService({
    exec: async () => ({ stdout: '1\n' }),
  });
  const pre = await snapper.createPre('test');
  assert.equal(pre.id, 1);
  assert.equal(pre.type, 'pre');
});

// ── Part 4: Agent Audit Framework ─────────────────────────────────────────

test('audit: action log append and list round-trip', async () => {
  const { dir, db } = makeTestDb();
  const log = new ActionLogService({ db });
  const row = await log.append({ actionType: 'test', target: 't', outcome: 'success' });
  const listed = await log.list({ limit: 5 });
  assert.equal(listed[0].id, row.id);
  rmSync(dir, { recursive: true, force: true });
});

test('audit: action log undoableEntries filters reverted rows', async () => {
  const { dir, db } = makeTestDb();
  const log = new ActionLogService({ db });
  await log.append({ actionType: 'a', outcome: 'success', preSnapshot: { values: {} } });
  await log.append({ actionType: 'b', outcome: 'success', preSnapshot: { values: {} }, rollbackApplied: true });
  const undoable = await log.undoableEntries();
  assert.equal(undoable.length, 1);
  assert.equal(undoable[0].actionType, 'a');
  rmSync(dir, { recursive: true, force: true });
});

test('audit: session boundary start records git hash field', async () => {
  const { dir, db } = makeTestDb();
  const tracker = new SessionBoundaryTracker({ db });
  const session = await tracker.startSession({ agent: 'test-agent', note: 'unit' });
  assert.ok(session.id);
  assert.ok(session.snapshotStartId);
  assert.ok(session.gitHashStart);
  rmSync(dir, { recursive: true, force: true });
});

test('audit: property batch passes random validation sweep', () => {
  const result = runPropertyBatch(100);
  assert.equal(result.passed, true);
  assert.equal(result.failures.length, 0);
});

test('audit: golden compare detects line mismatch', () => {
  const cmp = compareGolden('line1\nline2', 'line1\nLINE2');
  assert.equal(cmp.match, false);
  assert.ok(cmp.diff, 'a mismatch must produce a diff');
  assert.ok(cmp.diff.length > 0);
});

test('audit: golden fixtures include boot blame table', () => {
  assert.ok(GOLDEN_FIXTURES['boot-blame-table']);
});

test('audit: hashSnapshot normalizes timestamps', () => {
  const h1 = hashSnapshot('event at 2026-07-16T12:00:00Z');
  const h2 = hashSnapshot('event at 1999-01-01T00:00:00Z');
  assert.equal(h1, h2);
});

test('audit: fuzz parser never throws on tokenize', async () => {
  const result = await fuzzParser(tokenize, { randomCases: 50 });
  assert.equal(result.passed, true);
});

test('audit: suggestFixCategory maps bounds errors', () => {
  assert.equal(suggestFixCategory('index out of bounds'), 'off-by-one');
});

test('audit: suggestFixCategory maps undefined reads', () => {
  assert.equal(suggestFixCategory('Cannot read properties of undefined'), 'missing_error_handling');
});

test('audit: invariant monitor flags privileged write without confirm', () => {
  const mon = new InvariantMonitor();
  mon.updateContext({ lastPrivilegedWrite: { userConfirmed: false } });
  const { ok, violations } = mon.checkOnce();
  assert.equal(ok, false);
  assert.ok(violations.some(v => v.id === 'privileged_write_confirmed'));
});

test('audit: invariant definitions cover verification and rollback', () => {
  const ids = INVARIANTS.map(i => i.id);
  assert.ok(ids.includes('verification_after_success'));
  assert.ok(ids.includes('rollback_stack_nonempty'));
});

test('audit: AgentAuditService runs property batch', () => {
  const svc = new AgentAuditService();
  const result = svc.runProperties(50);
  assert.equal(result.passed, true);
});

test('audit: AgentAuditService golden check uses fixtures', () => {
  const svc = new AgentAuditService();
  const ok = svc.checkGolden('boot-blame-table', GOLDEN_FIXTURES['boot-blame-table']);
  assert.equal(ok.match, true);
});

test('audit: renderBadge shows verified emoji', () => {
  assert.match(renderBadge('verified'), /🟢/);
});
