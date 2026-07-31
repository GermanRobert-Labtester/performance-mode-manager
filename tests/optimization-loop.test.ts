/**
 * Optimization loop — Measure → Recommend → Preview → Apply → Verify → Rollback
 * plus the top-15 feature modules.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOOP_PHASES,
  OptimizationLoopService,
  createBenchmarkSession,
  closeBenchmarkSession,
  interpretBenchmarkSession,
  TransactionalApplyService,
  buildOptimizationTimeline,
  summarizeHistory,
  evaluateAutomation,
  DEFAULT_RULES,
  detectWorkload,
  profileForWorkload,
  scoreProfileEffectiveness,
  compareEffectiveness,
  assessHardwareCompatibility,
  filterRecommendations,
  thermalBudgetSummary,
  estimateBatteryRuntime,
  comparePowerSavingAction,
  suggestPoliciesForWorkload,
  matchAppPolicy,
  buildPolicyFix,
  correlateRegression,
  explainFix,
  rankRecommendations,
  buildDryRunPlan,
  analyseBootPerformance,
  parseSystemdAnalyze,
  resolveProviders,
  mergeCatalogProviders,
  shouldAutoApplyAutomation,
  parseAutomationOptIn,
} from '../branches/shared/optimization-loop/index.js';
import { asOptimizationFix, asBisectWindow, asBisectVerdict } from '../branches/shared/ipc-validators/optimizationLoop.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { JsonDb } from '../branches/shared/storage/json-db.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('optimization loop exposes six canonical phases', () => {
  assert.deepEqual(LOOP_PHASES, [
    'measure', 'recommend', 'preview', 'apply', 'verify', 'rollback',
  ]);
});

test('benchmark session compares before and after runs', () => {
  const session = createBenchmarkSession({
    label: 'profile-a',
    baseline: { opsPerSec: 1000 },
  });
  const closed = closeBenchmarkSession(session, { opsPerSec: 1100 });
  assert.equal(closed.ok, true);
  assert.equal(closed.improved, true);
  const verdict = interpretBenchmarkSession(closed.session);
  assert.equal(verdict.verdict, 'improved');
});

test('transactional apply commits through pipeline-enabled apply', async () => {
  const calls: string[] = [];
  const txn = new TransactionalApplyService({
    applyFn: async fix => {
      calls.push(fix.type);
      return { success: true, logId: 'log-1' };
    },
  });
  const open = txn.begin({ type: 'applySetting', params: { key: 'vm.swappiness', value: 10 } });
  const result = await txn.commit(open.id);
  assert.equal(result.success, true);
  assert.deepEqual(calls, ['applySetting']);
});

test('optimization history projects action log entries', () => {
  const entries = [
    { id: '1', timestamp: Date.now(), actionType: 'action.apply_profile', outcome: 'success', verificationBadge: 'verified' },
    { id: '2', timestamp: Date.now() - 1000, actionType: 'action.set_swappiness', outcome: 'failure', verificationBadge: 'failed' },
  ];
  const summary = summarizeHistory(entries);
  assert.equal(summary.total, 2);
  assert.equal(summary.verifiedCount, 1);
  assert.ok(buildOptimizationTimeline(entries).byDay);
});

test('automation engine fires thermal and battery rules', () => {
  const hot = evaluateAutomation(DEFAULT_RULES, { cpuTempC: 92 });
  assert.ok(hot.fired.some(f => f.rule.id === 'thermal-throttle'));
  const battery = evaluateAutomation(DEFAULT_RULES, { onBattery: true });
  assert.ok(battery.fired.some(f => f.rule.id === 'battery-saver'));
});

test('workload detector classifies gaming and idle', () => {
  const gaming = detectWorkload([{ name: 'steam' }, { name: 'gamescope' }]);
  assert.equal(gaming.primary, 'gaming');
  assert.equal(profileForWorkload('gaming'), 'extreme-performance');
  const idle = detectWorkload([], { cpuIdlePct: 95 });
  assert.equal(idle.primary, 'idle');
});

test('profile effectiveness scores dimensions and compares deltas', () => {
  const before = scoreProfileEffectiveness({ latencyMs: 120, throughputOps: 8000, cpuTempC: 78 });
  assert.ok(before.overall != null);
  const cmp = compareEffectiveness(
    { latencyMs: 120, throughputOps: 8000, cpuTempC: 78 },
    { latencyMs: 90, throughputOps: 12000, cpuTempC: 72 },
  );
  assert.equal(cmp.improved, true);
});

test('hardware profile builder blocks incompatible GPU tweaks', () => {
  const fix = { type: 'applySetting', params: { key: 'amdgpu.ppfeaturemask', value: 1 } };
  const check = assessHardwareCompatibility(fix, { cpuVendor: 'intel', gpuVendor: 'nvidia' });
  assert.equal(check.compatible, false);
  const filtered = filterRecommendations([{ fix }], { gpuVendor: 'nvidia' });
  assert.equal(filtered.length, 0);
});

test('thermal budget controller adapts to workload', () => {
  const perf = thermalBudgetSummary({ pl1W: 20, pl2W: 35, tauSec: 28 }, { primary: 'gaming' });
  assert.equal(perf.available, true);
  assert.equal(perf.recommendation, 'performance');
});

test('battery forecast estimates runtime and compares actions', () => {
  const base = estimateBatteryRuntime({ chargePct: 50, drainW: 10, capacityWh: 50, onBattery: true });
  assert.equal(base.available, true);
  assert.ok((base.forecastMinutes ?? 0) > 0);
  const cmp = comparePowerSavingAction(
    { chargePct: 50, drainW: 12, capacityWh: 50, onBattery: true },
    { chargePct: 50, drainW: 9, capacityWh: 50, onBattery: true },
  );
  assert.equal(cmp.available, true);
  assert.equal(cmp.available && cmp.improved, true);
});

test('per-app policies match processes and build cgroup fixes', () => {
  const rules = suggestPoliciesForWorkload({ primary: 'gaming' });
  const match = matchAppPolicy('steamwebhelper', rules);
  assert.ok(match);
  const fix = buildPolicyFix(match, 4242);
  assert.ok(fix?.params);
  assert.equal(fix.type, 'setCgroupLimits');
  assert.equal(fix.params.pid, 4242);
});

test('regression detector correlates package updates with benchmark regressions', () => {
  const now = Date.now();
  const report = correlateRegression({
    history: [{ timestamp: now - 1000, id: 'a1' }],
    packageEvents: [{ timestamp: now - 2000, package: 'kernel' }],
    benchmarkSessions: [{
      id: 'b1',
      endedAt: now - 1500,
      comparison: { improved: false, deltaPct: -12 },
    }],
  });
  assert.equal(report.regressions, 1);
  assert.ok(report.suspects.length >= 1);
});

test('explainability and dry-run planner surface rollback steps', () => {
  const fix = { type: 'applySetting', params: { key: 'vm.swappiness', value: 10 } };
  const explanation = explainFix(fix);
  assert.equal(explanation.available, true);
  const plan = buildDryRunPlan(fix, { preSnapshot: { values: { 'vm.swappiness': '60' } } });
  assert.ok(plan.commands.length >= 1);
  assert.ok(plan.rollbackPlan.length >= 1);
  const ranked = rankRecommendations([
    { severity: 'low', confidence: 0.2 },
    { severity: 'high', confidence: 0.5 },
  ]);
  assert.equal(ranked[0].severity, 'high');
});

test('boot laboratory parses systemd-analyze output', () => {
  const summary = parseSystemdAnalyze('Startup finished in 4.521s (kernel) + 8.102s (userspace) = 12.623s');
  assert.equal(summary.totalSec, 12.623);
  const lab = analyseBootPerformance({
    analyzeText: 'Startup finished in 12.623s',
    blameText: '  2.100s plymouth-quit.service\n  1.400s NetworkManager.service',
    baselineMs: 10000,
  });
  assert.equal(lab.totalMs, 12623);
  assert.ok(lab.regression);
  assert.equal(lab.regression.regressed, true);
  assert.ok(lab.slowestUnits.length >= 2);
});

test('plugin provider resolves builtin vendors and merges catalog', () => {
  const providers = resolveProviders({ hardware: { cpuVendor: 'amd', gpuVendor: 'amd' }, distro: 'fedora' });
  assert.ok(providers.some(p => p.id === 'provider.amd'));
  const merged = mergeCatalogProviders({ plugins: [{ id: 'demo', name: 'Demo', url: 'https://x', version: '1.0.0' }] });
  assert.ok(merged.total >= merged.builtin.length);
});

test('automation opt-in applies only when enabled and a rule fired', () => {
  assert.equal(parseAutomationOptIn('true'), true);
  assert.equal(parseAutomationOptIn('0'), false);
  const off = shouldAutoApplyAutomation({ autoApplyEnabled: false, firedCount: 1, primary: { action: { type: 'applyProfile' } } });
  assert.equal(off.apply, false);
  const on = shouldAutoApplyAutomation({
    autoApplyEnabled: true,
    firedCount: 1,
    primary: { action: { type: 'applyProfile', params: { profileKey: 'balanced' } }, reason: 'On battery', rule: { id: 'battery-saver' } },
  });
  assert.equal(on.apply, true);
  assert.equal(on.ruleId, 'battery-saver');
});

test('IPC validators accept optimisation fixes and bisect windows', () => {
  assert.deepEqual(
    asOptimizationFix({ type: 'applyProfile', params: { profileKey: 'balanced' } }),
    { type: 'applyProfile', params: { profileKey: 'balanced' } },
  );
  assert.equal(asOptimizationFix({ type: 'evil' }), null);
  assert.deepEqual(asBisectWindow({ goodAt: 1, badAt: 5 }), { goodAt: 1, badAt: 5 });
  assert.equal(asBisectWindow({ goodAt: 5, badAt: 1 }), null);
  assert.equal(asBisectVerdict('good'), 'good');
  assert.equal(asBisectVerdict('nope'), null);
});

test('optimization loop service runs preview gate before apply', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pmm-loop-'));
  const db = new JsonDb({
    dir,
    tables: { action_log: [], pending_verifications: [] },
  });
  const log = new ActionLogService({ db });
  const loop = new OptimizationLoopService({
    log,
    benchmark: { runQuickSuite: async () => ({ opsPerSec: 1000, available: true }), loadHistory: async () => [] },
    applyFn: async () => ({ success: true, logId: 'x' }),
    undo: { undoLast: async () => ({ success: true }) },
    hardwareFn: async () => ({ cpuVendor: 'intel', gpuVendor: 'intel' }),
    baselineFn: async () => ({ bootTimeMs: 12000 }),
  });

  const measure = await loop.measure({ processes: [{ name: 'firefox' }], stats: { cpu: { idlePct: 20 } } });
  assert.equal(measure.phase, 'measure');
  assert.ok(measure.sessionId);

  const recommend = await loop.recommend({
    findings: [],
    processes: [{ name: 'steam' }],
    stats: { cpu: { tempC: 70 }, power: { onBattery: false } },
    measure,
  });
  assert.equal(recommend.phase, 'recommend');
  assert.ok(recommend.recommendations.length >= 1);

  const fix = { type: 'applyProfile', params: { profileKey: 'balanced' } };
  const preview = await loop.preview(fix, measure);
  assert.equal(preview.phase, 'preview');
  assert.equal(preview.ok, true);

  const blocked = await loop.preview(
    { type: 'applySetting', params: { key: 'amdgpu.foo', value: 1 } },
    { hardware: { cpuVendor: 'intel', gpuVendor: 'nvidia' } },
  );
  assert.equal(blocked.ok, false);

  rmSync(dir, { recursive: true, force: true });
});

test('full cycle auto-rolls back when verify reports regression', async () => {
  const rollbacks = [];
  const txn = new TransactionalApplyService({
    applyFn: async () => ({ success: true, logId: 'x' }),
  });
  const loop = new OptimizationLoopService({
    log: { list: async () => [] },
    benchmark: {
      runQuickSuite: async label => ({ opsPerSec: label === 'loop-verify' ? 500 : 1000, available: true, stressNg: { opsPerSec: label === 'loop-verify' ? 500 : 1000 } }),
      loadHistory: async () => [],
    },
    transactional: txn,
    undo: { undoLast: async () => { rollbacks.push(1); return { success: true }; } },
    hardwareFn: async () => ({ cpuVendor: 'intel' }),
    baselineFn: async () => ({}),
  });
  loop.sessions.set('s1', {
    id: 's1',
    label: 'test',
    startedAt: Date.now(),
    baseline: { opsPerSec: 1000 },
    before: { opsPerSec: 1000 },
    after: null,
    status: 'open',
  });
  const result = await loop.runFullCycle(
    { type: 'applyProfile', params: { profileKey: 'balanced' } },
    {
      measure: {
        sessionId: 's1',
        baseline: {},
        workload: detectWorkload([]),
        hardware: { cpuVendor: 'intel' },
      },
      recommend: { recommendations: [] },
    },
  );
  assert.equal(result.success, false);
  assert.equal(rollbacks.length, 1);
});
