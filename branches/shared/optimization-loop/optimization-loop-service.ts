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
import { isJsonObject } from '../safe-json.js';
import type { ActionLogEntry } from '../audit/action-log-service.js';
import type { BenchmarkScore } from '../benchmarking/verdict-engine.js';
import type { BisectPlan } from '../qol/regression-bisect-service.js';
import type { AppPolicy } from './per-app-policies.js';
import type { EffectivenessMetrics } from './profile-effectiveness.js';
import type { BenchmarkSession } from './benchmark-session.js';
import type {
  BaselineMetrics,
  CatalogInput,
  HardwareProfile,
  LoopFinding,
  LoopProcess,
  LoopStats,
  OptimizationFix,
  PreActionSnapshotLike,
  WorkloadAssessment,
} from './contracts.js';
import type {
  OptimizationApplyFn,
  TransactionalApplyService,
} from './transactional-apply.js';

export const LOOP_PHASES = Object.freeze([
  'measure', 'recommend', 'preview', 'apply', 'verify', 'rollback',
]);

interface BenchmarkRun extends BenchmarkScore {
  readonly id?: string;
  readonly timestamp?: number;
  readonly available?: boolean;
  readonly stressNg?: { readonly opsPerSec?: number | null };
  readonly comparison?: unknown;
}

interface BenchmarkPort {
  runQuickSuite(label?: string): Promise<BenchmarkRun>;
  runVerificationSuite?(label?: string): Promise<BenchmarkRun>;
  loadHistory(): Promise<readonly BenchmarkRun[]>;
}

interface ActionLogPort {
  list(options?: { readonly limit?: number }): Promise<ActionLogEntry[]>;
}

interface UndoPort {
  undoLast(): Promise<{ readonly success: boolean; readonly error?: string }>;
}

interface MeasureSnapshot {
  readonly sessionId: string;
  readonly baseline: BaselineMetrics;
  readonly hardware: HardwareProfile;
  readonly workload: WorkloadAssessment;
}

interface RecommendSnapshot {
  readonly recommendations: readonly unknown[];
}

interface FullCycleContext {
  readonly measure?: MeasureSnapshot;
  readonly recommend?: RecommendSnapshot;
  readonly processes?: readonly LoopProcess[];
  readonly stats?: LoopStats | null;
  readonly findings?: readonly LoopFinding[];
  readonly userConfirmed?: boolean;
  readonly beforeMetrics?: BaselineMetrics | null;
  readonly afterStats?: LoopStats | null;
  readonly autoRollback?: boolean;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeOptimizationFix(value: unknown): OptimizationFix | null {
  if (!isJsonObject(value) || typeof value.type !== 'string' || !value.type.trim()) return null;
  return {
    type: value.type.trim(),
    ...(isJsonObject(value.params) ? { params: value.params } : {}),
    ...(typeof value.label === 'string' ? { label: value.label } : {}),
  };
}

function cpuIdlePct(stats: LoopStats | null): number | null {
  if (finite(stats?.cpu)) return Math.max(0, Math.min(100, 100 - stats.cpu));
  return finite(stats?.cpu?.idlePct) ? stats.cpu.idlePct : null;
}

function cpuTemperature(stats: LoopStats | null): number | null {
  if (finite(stats?.temp)) return stats.temp;
  return !finite(stats?.cpu) && finite(stats?.cpu?.tempC) ? stats.cpu.tempC : null;
}

function powerTelemetry(stats: LoopStats | null) {
  if (finite(stats?.power)) {
    return { drawW: stats.power, dischargeW: null, onBattery: false };
  }
  return {
    drawW: finite(stats?.power?.drawW) ? stats.power.drawW : null,
    dischargeW: finite(stats?.power?.dischargeW) ? stats.power.dischargeW : null,
    onBattery: stats?.power?.onBattery === true,
  };
}

export class OptimizationLoopService {
  readonly log: ActionLogPort;
  readonly benchmark: BenchmarkPort;
  readonly applyFn: OptimizationApplyFn;
  readonly undo: UndoPort;
  readonly hardwareFn: () => Promise<HardwareProfile>;
  readonly baselineFn: () => Promise<BaselineMetrics>;
  readonly transactional: TransactionalApplyService;
  readonly sessions: Map<string, BenchmarkSession>;

  constructor({
    log = actionLog,
    benchmark = benchmarkService,
    applyFn = applyFixDescriptor,
    undo = undoService,
    hardwareFn = collectHardwareProfile,
    baselineFn = captureBaselineMetrics,
    transactional = transactionalApply,
  }: {
    readonly log?: ActionLogPort;
    readonly benchmark?: BenchmarkPort;
    readonly applyFn?: OptimizationApplyFn;
    readonly undo?: UndoPort;
    readonly hardwareFn?: () => Promise<HardwareProfile>;
    readonly baselineFn?: () => Promise<BaselineMetrics>;
    readonly transactional?: TransactionalApplyService;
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

  async measure({
    processes = [],
    stats = null,
  }: { readonly processes?: readonly LoopProcess[]; readonly stats?: LoopStats | null } = {}) {
    const [baseline, hardware]: [BaselineMetrics, HardwareProfile] = await Promise.all([
      this.baselineFn().catch((): BaselineMetrics => ({})),
      this.hardwareFn().catch((): HardwareProfile => ({})),
    ]);
    const workload = detectWorkload(processes, { cpuIdlePct: cpuIdlePct(stats) });
    const bench: BenchmarkRun = await this.benchmark.runQuickSuite('loop-measure')
      .catch((): BenchmarkRun => ({ available: false }));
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
        drainW: powerTelemetry(stats).dischargeW,
        capacityWh: stats?.battery?.capacityWh ?? null,
        onBattery: powerTelemetry(stats).onBattery,
      }),
      thermal: thermalBudgetSummary(stats?.thermal ?? {}, workload),
      capturedAt: Date.now(),
    };
  }

  async recommend({
    findings = [],
    processes = [],
    stats = null,
    measure = null,
  }: {
    readonly findings?: readonly LoopFinding[];
    readonly processes?: readonly LoopProcess[];
    readonly stats?: LoopStats | null;
    readonly measure?: MeasureSnapshot | null;
  } = {}) {
    const hardware: HardwareProfile = measure?.hardware
      ?? await this.hardwareFn().catch((): HardwareProfile => ({}));
    const workload = measure?.workload ?? detectWorkload(processes, { cpuIdlePct: cpuIdlePct(stats) });
    const raw = findings.flatMap(f => {
      const fix = normalizeOptimizationFix(f.suggestedFix);
      if (!fix) return [];
      return [{
        id: f.id,
        title: f.title ?? f.id,
        severity: f.severity ?? 'medium',
        confidence: finite(Number(f.confidence)) ? Math.max(0, Math.min(1, Number(f.confidence))) : 0.5,
        fix,
        explanation: explainFix(fix, { hardware, workload }),
      }];
    });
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
      cpuTempC: cpuTemperature(stats),
      onBattery: powerTelemetry(stats).onBattery,
      workload: workload.primary,
      suggestedProfile: workload.suggestedProfile,
      hour: new Date().getHours(),
      runningApps: processes.map(p => p.name).filter((name): name is string => Boolean(name)),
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

  async preview(
    fix: OptimizationFix,
    context: {
      readonly hardware?: HardwareProfile | null;
      readonly workload?: WorkloadAssessment | null;
      readonly preSnapshot?: PreActionSnapshotLike | null;
    } = {},
  ) {
    const hardware = context.hardware ?? null;
    const compatibility = assessHardwareCompatibility(fix, hardware ?? {});
    if (!compatibility.compatible) {
      return { phase: 'preview', ok: false, blocked: compatibility.blocked, hardware: compatibility };
    }
    const plan = buildDryRunPlan(fix, context);
    return { phase: 'preview', ok: true, plan, hardware: compatibility };
  }

  async apply(
    fix: OptimizationFix,
    {
      userConfirmed = true,
      transactional = true,
      label = 'optimization-loop',
    }: {
      readonly userConfirmed?: boolean;
      readonly transactional?: boolean;
      readonly label?: string;
    } = {},
  ) {
    if (transactional) {
      const txn = this.transactional.begin(fix, { label });
      const result = await this.transactional.commit(txn.id, { userConfirmed });
      return { phase: 'apply', ...result };
    }
    const result = await this.applyFn(fix, { usePipeline: true, userConfirmed, snapshotLabel: label });
    return { phase: 'apply', success: result.success, error: result.error ?? null, result };
  }

  async verify({
    sessionId = null,
    beforeMetrics = null,
    afterStats = null,
  }: {
    readonly sessionId?: string | null;
    readonly beforeMetrics?: BaselineMetrics | null;
    readonly afterStats?: LoopStats | null;
  } = {}) {
    const runVerify = this.benchmark.runVerificationSuite
      ? this.benchmark.runVerificationSuite('loop-verify')
      : this.benchmark.runQuickSuite('loop-verify');
    const afterBench = await runVerify.catch(() => null);
    let session = sessionId ? this.sessions.get(sessionId) : null;
    if (session && afterBench) {
      const closed = closeBenchmarkSession(session, afterBench, {
        beforeThermalC: beforeMetrics?.cpuTempC ?? null,
        afterThermalC: cpuTemperature(afterStats),
        beforePowerW: beforeMetrics?.powerW ?? null,
        afterPowerW: powerTelemetry(afterStats).drawW,
      });
      session = closed.session;
      this.sessions.set(session.id, session);
    }
    const effectiveness = compareEffectiveness(beforeMetrics ?? {}, {
      throughputOps: afterBench?.stressNg?.opsPerSec ?? null,
      cpuTempC: cpuTemperature(afterStats),
      powerW: powerTelemetry(afterStats).drawW,
      fanRpm: afterStats?.fan?.rpm ?? null,
      onBattery: powerTelemetry(afterStats).onBattery,
    });
    const benchVerdict = session ? interpretBenchmarkSession(session) : null;
    return {
      phase: 'verify',
      session,
      benchmark: afterBench,
      effectiveness,
      benchVerdict,
      battery: comparePowerSavingAction(
        {
          chargePct: beforeMetrics?.chargePct ?? null,
          drainW: beforeMetrics?.drainW ?? null,
          onBattery: true,
        },
        {
          chargePct: afterStats?.battery?.percent ?? null,
          drainW: powerTelemetry(afterStats).dischargeW,
          onBattery: powerTelemetry(afterStats).onBattery,
        },
      ),
    };
  }

  async rollback() {
    const result = await this.undo.undoLast();
    return { phase: 'rollback', ...result };
  }

  async runFullCycle(fix: OptimizationFix, context: FullCycleContext = {}) {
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
    const benchmarkVerdict = verified.benchVerdict?.verdict;
    const regressed = benchmarkVerdict !== undefined
      && ['regressed', 'less_efficient', 'unstable'].includes(benchmarkVerdict);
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

  async analyseRegression({
    packageEvents = [],
    windowMs,
  }: {
    readonly packageEvents?: readonly { readonly package: string; readonly timestamp?: number }[];
    readonly windowMs?: number;
  } = {}) {
    const [history, benchHistory] = await Promise.all([
      this.log.list({ limit: 200 }),
      this.benchmark.loadHistory(),
    ]);
    const sessions = benchHistory.flatMap(r => {
      if (typeof r.id !== 'string' || !finite(r.timestamp)) return [];
      const comparison = isJsonObject(r.comparison)
        ? {
          ...(typeof r.comparison.improved === 'boolean' ? { improved: r.comparison.improved } : {}),
          ...(finite(r.comparison.deltaPct) ? { deltaPct: r.comparison.deltaPct } : {}),
        }
        : null;
      return [{ id: r.id, endedAt: r.timestamp, comparison }];
    });
    return correlateRegression({
      history,
      packageEvents,
      benchmarkSessions: sessions,
      ...(windowMs === undefined ? {} : { windowMs }),
    });
  }

  analyseBoot({
    analyzeText = '',
    blameText = '',
    baselineMs = null,
  }: {
    readonly analyzeText?: unknown;
    readonly blameText?: unknown;
    readonly baselineMs?: number | null;
  } = {}) {
    return analyseBootPerformance({ analyzeText, blameText, baselineMs });
  }

  buildBisectPlan({ goodAt, badAt }: { readonly goodAt: number; readonly badAt: number }) {
    return this.log.list({ limit: 200 }).then(entries =>
      buildRegressionBisect(
        entries.filter(e => e.preSnapshot).map(e => ({ id: e.id, timestamp: e.timestamp, undo: { type: 'restore', preSnapshot: e.preSnapshot } })),
        { goodAt, badAt },
      ),
    );
  }

  advanceBisect(plan: BisectPlan | null | undefined, verdict: unknown) {
    return advanceRegressionBisect(plan, verdict);
  }

  scoreEffectiveness(metrics: EffectivenessMetrics) {
    return scoreProfileEffectiveness(metrics);
  }

  listProviders(context: { readonly hardware?: HardwareProfile; readonly distro?: string | null } = {}) {
    return resolveProviders(context);
  }

  listCatalogProviders(
    catalogJson: CatalogInput,
    opts: { readonly query?: string; readonly distro?: string | null } = {},
  ) {
    return mergeCatalogProviders(catalogJson, opts);
  }

  matchPolicy(processName: unknown, rules: readonly AppPolicy[]) {
    return matchAppPolicy(processName, rules);
  }
}

export default new OptimizationLoopService();
