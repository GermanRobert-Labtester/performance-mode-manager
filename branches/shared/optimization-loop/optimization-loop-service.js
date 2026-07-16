// Measure → Recommend → Preview → Apply → Verify → Roll back

import actionLog from '../audit/action-log-service.js';
import benchmarkService from '../reporting/benchmark-service.js';
import { applyFixDescriptor } from '../apply-fix.js';
import undoService from '../qol/undo-service.js';
import { captureBaselineMetrics } from '../qol/first-run-wizard.js';
import { collectHardwareProfile } from '../tuning/hardware-profile.js';
import { buildRegressionBisect, advanceRegressionBisect } from '../qol/regression-bisect-service.js';

import { createBenchmarkSession, closeBenchmarkSession, interpretBenchmarkSession } from './benchmark-session.js';
import transactionalApply from './transactional-apply.js';
import { summarizeHistory, buildOptimizationTimeline } from './optimization-history.js';
import { evaluateAutomation, DEFAULT_RULES } from './automation-engine.js';
import { detectWorkload } from './workload-detector.js';
import { scoreProfileEffectiveness, compareEffectiveness } from './profile-effectiveness.js';
import { assessHardwareCompatibility, filterRecommendations } from './hardware-profile-builder.js';
import { thermalBudgetSummary } from './thermal-budget-controller.js';
import { estimateBatteryRuntime, comparePowerSavingAction } from './battery-forecast.js';
import { suggestPoliciesForWorkload, matchAppPolicy, buildPolicyFix } from './per-app-policies.js';
import { correlateRegression } from './regression-detector.js';
import { explainFix, rankRecommendations } from './explainability.js';
import { buildDryRunPlan } from './dry-run-planner.js';
import { analyseBootPerformance } from './boot-laboratory.js';
import { resolveProviders, mergeCatalogProviders } from './plugin-provider.js';

export const LOOP_PHASES = Object.freeze([
  'measure', 'recommend', 'preview', 'apply', 'verify', 'rollback',
]);

export class OptimizationLoopService {
  constructor({
    log = actionLog,
    benchmark = benchmarkService,
    applyFn = applyFixDescriptor,
    undo = undoService,
    hardwareFn = collectHardwareProfile,
    baselineFn = captureBaselineMetrics,
    transactional = transactionalApply,
  } = {}) {
    this.log = log;
    this.benchmark = benchmark;
    this.applyFn = applyFn;
    this.undo = undo;
    this.hardwareFn = hardwareFn;
    this.baselineFn = baselineFn;
    this.transactional = transactional;
    this.sessions = new Map();
  }

  async measure({ processes = [], stats = null } = {}) {
    const [baseline, hardware] = await Promise.all([
      this.baselineFn().catch(() => ({})),
      this.hardwareFn().catch(() => ({})),
    ]);
    const workload = detectWorkload(processes, { cpuIdlePct: stats?.cpu?.idlePct ?? null });
    const bench = await this.benchmark.runQuickSuite('loop-measure').catch(() => ({ available: false }));
    const session = createBenchmarkSession({ label: 'measure', baseline: bench });
    this.sessions.set(session.id, session);
    return {
      phase: 'measure',
      sessionId: session.id,
      baseline,
      hardware,
      workload,
      benchmark: bench,
      battery: estimateBatteryRuntime({
        chargePct: stats?.battery?.percent ?? null,
        drainW: stats?.power?.dischargeW ?? null,
        capacityWh: stats?.battery?.capacityWh ?? null,
        onBattery: stats?.power?.onBattery ?? false,
      }),
      thermal: thermalBudgetSummary(stats?.thermal ?? {}, workload),
      capturedAt: Date.now(),
    };
  }

  async recommend({ findings = [], processes = [], stats = null, measure = null } = {}) {
    const hardware = measure?.hardware ?? await this.hardwareFn().catch(() => ({}));
    const workload = measure?.workload ?? detectWorkload(processes, { cpuIdlePct: stats?.cpu?.idlePct ?? null }); // eslint-disable-line no-unused-vars -- reserved for future policy weighting
    const raw = (findings ?? [])
      .filter(f => f?.suggestedFix)
      .map(f => ({
        id: f.id,
        title: f.title ?? f.id,
        severity: f.severity ?? 'medium',
        confidence: f.confidence ?? 0.5,
        fix: f.suggestedFix,
        explanation: explainFix(f.suggestedFix, { hardware, workload }),
      }));
    const eligible = filterRecommendations(raw, hardware);
    const profileRec = workload.suggestedProfile
      ? [{
        id: 'workload-profile',
        title: `Switch to ${workload.suggestedProfile}`,
        severity: 'medium',
        confidence: workload.confidence / 10,
        fix: { type: 'applyProfile', params: { profileKey: workload.suggestedProfile } },
      }]
      : [];
    const policies = suggestPoliciesForWorkload(workload).map((rule, i) => ({
      id: `policy-${i}`,
      title: rule.label,
      severity: 'low',
      confidence: 0.4,
      fix: buildPolicyFix(rule, processes[0]?.pid ?? null),
    })).filter(r => r.fix);
    const recommendations = rankRecommendations([...eligible, ...profileRec, ...policies]);
    const automation = evaluateAutomation(DEFAULT_RULES, {
      cpuTempC: stats?.cpu?.tempC ?? null,
      onBattery: stats?.power?.onBattery ?? false,
      workload: workload.primary,
      suggestedProfile: workload.suggestedProfile,
      hour: new Date().getHours(),
      runningApps: processes.map(p => p.name).filter(Boolean),
    });
    return {
      phase: 'recommend',
      recommendations,
      automation,
      workload,
      hardware,
      providers: resolveProviders({ hardware, distro: hardware.distroId ?? null }),
    };
  }

  async preview(fix, context = {}) {
    const hardware = context.hardware ?? null;
    const compatibility = assessHardwareCompatibility(fix, hardware ?? {});
    if (!compatibility.compatible) {
      return { phase: 'preview', ok: false, blocked: compatibility.blocked, hardware: compatibility };
    }
    const plan = buildDryRunPlan(fix, context);
    return { phase: 'preview', ok: true, plan, hardware: compatibility };
  }

  async apply(fix, { userConfirmed = true, transactional = true, label = 'optimization-loop' } = {}) {
    if (transactional) {
      const txn = this.transactional.begin(fix, { label });
      const result = await this.transactional.commit(txn.id, { userConfirmed });
      return { phase: 'apply', ...result };
    }
    const result = await this.applyFn(fix, { usePipeline: true, userConfirmed, snapshotLabel: label });
    return { phase: 'apply', success: result.success, result };
  }

  async verify({ sessionId = null, beforeMetrics = null, afterStats = null } = {}) {
    const runVerify = this.benchmark.runVerificationSuite
      ? this.benchmark.runVerificationSuite('loop-verify')
      : this.benchmark.runQuickSuite('loop-verify');
    const afterBench = await runVerify.catch(() => null);
    let session = sessionId ? this.sessions.get(sessionId) : null;
    if (session && afterBench) {
      const closed = closeBenchmarkSession(session, afterBench, {
        beforeThermalC: beforeMetrics?.cpuTempC ?? null,
        afterThermalC: afterStats?.cpu?.tempC ?? null,
        beforePowerW: beforeMetrics?.powerW ?? null,
        afterPowerW: afterStats?.power?.drawW ?? null,
      });
      session = closed.session;
      this.sessions.set(sessionId, session);
    }
    const effectiveness = compareEffectiveness(beforeMetrics ?? {}, {
      throughputOps: afterBench?.stressNg?.opsPerSec ?? null,
      cpuTempC: afterStats?.cpu?.tempC ?? null,
      powerW: afterStats?.power?.drawW ?? null,
      fanRpm: afterStats?.fan?.rpm ?? null,
      onBattery: afterStats?.power?.onBattery ?? false,
    });
    const benchVerdict = session ? interpretBenchmarkSession(session) : null;
    return {
      phase: 'verify',
      session,
      benchmark: afterBench,
      effectiveness,
      benchVerdict,
      battery: comparePowerSavingAction(
        { chargePct: beforeMetrics?.chargePct, drainW: beforeMetrics?.drainW, onBattery: true },
        { chargePct: afterStats?.battery?.percent, drainW: afterStats?.power?.dischargeW, onBattery: afterStats?.power?.onBattery },
      ),
    };
  }

  async rollback() {
    const result = await this.undo.undoLast();
    return { phase: 'rollback', ...result };
  }

  async runFullCycle(fix, context = {}) {
    const measure = context.measure ?? await this.measure(context);
    const recommend = context.recommend ?? await this.recommend({ ...context, measure });
    const preview = await this.preview(fix, { ...context, ...measure });
    if (!preview.ok) return { abortedAt: 'preview', measure, recommend, preview };
    const applied = await this.apply(fix, { userConfirmed: context.userConfirmed !== false });
    const verified = await this.verify({
      sessionId: measure.sessionId,
      beforeMetrics: context.beforeMetrics ?? null,
      afterStats: context.afterStats ?? null,
    });
    const regressed = ['regressed', 'less_efficient', 'unstable'].includes(verified.benchVerdict?.verdict);
    let rollbackResult = null;
    if (applied.success && regressed && context.autoRollback !== false) {
      rollbackResult = await this.rollback();
    }
    return {
      phases: LOOP_PHASES,
      measure,
      recommend,
      preview,
      apply: applied,
      verify: verified,
      rollback: rollbackResult,
      success: applied.success && !regressed,
    };
  }

  async getHistory({ limit = 50 } = {}) {
    const entries = await this.log.list({ limit });
    return summarizeHistory(entries);
  }

  async getTimeline({ limit = 50 } = {}) {
    const entries = await this.log.list({ limit });
    return buildOptimizationTimeline(entries, { limit });
  }

  async analyseRegression({ packageEvents = [], windowMs } = {}) {
    const [history, benchHistory] = await Promise.all([
      this.log.list({ limit: 200 }),
      this.benchmark.loadHistory(),
    ]);
    const sessions = benchHistory.map(r => ({
      id: r.id,
      endedAt: r.timestamp,
      comparison: r.comparison ?? null,
    }));
    return correlateRegression({ history, packageEvents, benchmarkSessions: sessions, windowMs });
  }

  analyseBoot({ analyzeText = '', blameText = '', baselineMs = null } = {}) {
    return analyseBootPerformance({ analyzeText, blameText, baselineMs });
  }

  buildBisectPlan({ goodAt, badAt } = {}) {
    return this.log.list({ limit: 200 }).then(entries =>
      buildRegressionBisect(
        entries.filter(e => e.preSnapshot).map(e => ({ id: e.id, timestamp: e.timestamp, undo: { type: 'restore', preSnapshot: e.preSnapshot } })),
        { goodAt, badAt },
      ),
    );
  }

  advanceBisect(plan, verdict) {
    return advanceRegressionBisect(plan, verdict);
  }

  scoreEffectiveness(metrics) {
    return scoreProfileEffectiveness(metrics);
  }

  listProviders(context = {}) {
    return resolveProviders(context);
  }

  listCatalogProviders(catalogJson, opts = {}) {
    return mergeCatalogProviders(catalogJson, opts);
  }

  matchPolicy(processName, rules) {
    return matchAppPolicy(processName, rules);
  }
}

export default new OptimizationLoopService();