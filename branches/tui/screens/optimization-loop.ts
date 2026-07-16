// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screens for the Measure → Recommend → Preview → Apply → Verify → Rollback loop.

import optimizationLoop from '../../shared/optimization-loop/optimization-loop-service.js';
import diagnosis from '../../shared/diagnosis/diagnosis-service.js';
import monitor from '../../shared/monitoring/monitor-service.js';

export const showOptimizationLoopMixin = {
  async optimizationMeasure() {
    const [processes, stats] = await Promise.all([
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
    ]);
    const result = await optimizationLoop.measure({ processes, stats });
    this._lastOptimizationMeasure = result;
    console.log('\n📏 Measure\n');
    console.log(`  Workload: ${result.workload?.primary ?? 'unknown'}`);
    console.log(`  Session:  ${result.sessionId}`);
    if (result.benchmark?.score != null) console.log(`  Bench:    ${result.benchmark.score} ops/s`);
    await this.pause();
  },

  async optimizationRecommend() {
    const [findings, processes, stats] = await Promise.all([
      diagnosis.getFindings().catch(() => []),
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
    ]);
    const measure = this._lastOptimizationMeasure
      ?? await optimizationLoop.measure({ processes, stats }).catch(() => null);
    const result = await optimizationLoop.recommend({ findings, processes, stats, measure });
    this._lastOptimizationRecommend = result;
    console.log('\n💡 Recommend\n');
    result.recommendations.slice(0, 8).forEach((rec, i) => {
      console.log(`  ${i + 1}. [${rec.severity}] ${rec.title}`);
    });
    if (!result.recommendations.length) console.log('  (no recommendations)');
    await this.pause();
  },

  async optimizationPreview() {
    const rec = this._lastOptimizationRecommend?.recommendations?.[0];
    const fix = rec?.fix ?? { type: 'applyProfile', params: { profileKey: 'balanced' } };
    const result = await optimizationLoop.preview(fix, this._lastOptimizationMeasure ?? {});
    console.log('\n🔍 Preview\n');
    if (!result.ok) {
      console.log(`  Blocked: ${(result.blocked ?? []).join('; ')}`);
      await this.pause();
      return;
    }
    result.plan.commands.forEach(cmd => console.log(`  • ${cmd.command}`));
    console.log(`  Rollback steps: ${result.plan.rollbackPlan.length}`);
    this._lastOptimizationFix = fix;
    await this.pause();
  },

  async optimizationApply() {
    const fix = this._lastOptimizationFix
      ?? this._lastOptimizationRecommend?.recommendations?.[0]?.fix;
    if (!fix) {
      this.showError('Run Recommend or Preview first');
      await this.pause();
      return;
    }
    const result = await optimizationLoop.apply(fix, { userConfirmed: true });
    if (result.success) this.showSuccess('Optimisation applied');
    else this.showError(result.error ?? 'Apply failed');
    await this.pause();
  },

  async optimizationVerify() {
    const stats = await monitor.getSystemStats().catch(() => null);
    const result = await optimizationLoop.verify({
      sessionId: this._lastOptimizationMeasure?.sessionId ?? null,
      afterStats: stats,
    });
    console.log('\n✅ Verify\n');
    console.log(`  Bench verdict: ${result.benchVerdict?.verdict ?? 'n/a'}`);
    if (result.effectiveness?.delta != null) {
      console.log(`  Effectiveness delta: ${result.effectiveness.delta}`);
    }
    await this.pause();
  },

  async optimizationRollback() {
    const result = await optimizationLoop.rollback();
    if (result.success) this.showSuccess('Rolled back last change');
    else this.showError(result.error ?? 'Rollback failed');
    await this.pause();
  },

  async optimizationHistory() {
    const history = await optimizationLoop.getHistory({ limit: 30 });
    console.log('\n📜 Optimization History\n');
    history.entries.slice(0, 15).forEach(row => {
      console.log(`  [${row.verificationBadge}] ${row.actionType} → ${row.target}`);
    });
    if (!history.entries.length) console.log('  (empty)');
    await this.pause();
  },

  async optimizationFullCycle() {
    const fix = this._lastOptimizationFix
      ?? this._lastOptimizationRecommend?.recommendations?.[0]?.fix
      ?? { type: 'applyProfile', params: { profileKey: 'balanced' } };
    const [processes, stats, findings] = await Promise.all([
      monitor.getProcesses().catch(() => []),
      monitor.getSystemStats().catch(() => null),
      diagnosis.getFindings().catch(() => []),
    ]);
    const result = await optimizationLoop.runFullCycle(fix, { processes, stats, findings });
    if (result.success) this.showSuccess('Full cycle completed successfully');
    else this.showWarning(result.abortedAt ? `Aborted at ${result.abortedAt}` : 'Cycle completed with regression — rolled back');
    await this.pause();
  },

  async optimizationRegression() {
    const report = await optimizationLoop.analyseRegression();
    console.log('\n📉 Regression Detector\n');
    console.log(`  Regressions: ${report.regressions}`);
    console.log(`  ${report.recommendation}`);
    await this.pause();
  },

  async optimizationBisect() {
    const goodAt = Number(await this.ask('Good timestamp (ms): '));
    const badAt = Number(await this.ask('Bad timestamp (ms): '));
    const plan = await optimizationLoop.buildBisectPlan({ goodAt, badAt });
    console.log('\n🔎 Bisect\n');
    if (!plan.ok) {
      console.log(`  ${plan.error}`);
    } else {
      console.log(`  Next: ${plan.next?.id ?? plan.next?.timestamp}`);
      console.log(`  ${plan.instruction}`);
    }
    await this.pause();
  },

  async optimizationProviders() {
    const measure = await optimizationLoop.measure().catch(() => ({}));
    const providers = optimizationLoop.listProviders({ hardware: measure.hardware ?? {} });
    console.log('\n🧩 Providers\n');
    providers.forEach(p => console.log(`  • ${p.id} [${p.capabilities.join(', ')}]`));
    await this.pause();
  },

  async optimizationBootLab() {
    const { execFileAsync } = await import('../../shared/exec.js');
    const [analyzeText, blameText] = await Promise.all([
      execFileAsync('systemd-analyze', [], { timeout: 8000 }).then(r => r.stdout).catch(() => ''),
      execFileAsync('systemd-analyze', ['blame'], { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }).then(r => r.stdout).catch(() => ''),
    ]);
    const measure = await optimizationLoop.measure().catch(() => ({}));
    const lab = optimizationLoop.analyseBoot({
      analyzeText,
      blameText,
      baselineMs: measure.baseline?.bootTimeMs ?? null,
    });
    console.log('\n🚀 Boot Lab\n');
    console.log(`  Total: ${lab.totalMs ?? 'n/a'} ms`);
    lab.slowestUnits.slice(0, 5).forEach(u => console.log(`  ${u.delaySec}s  ${u.unit}`));
    if (lab.regression?.regressed) console.log('  ⚠ Boot regression vs baseline');
    await this.pause();
  },
};