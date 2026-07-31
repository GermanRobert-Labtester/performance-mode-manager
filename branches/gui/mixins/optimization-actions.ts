// BLOAT-01: optimization-loop + benchmark action handlers.
import { asRecord, finiteNumber, textValue } from '../renderer-contracts.js';
import { sanitizeErrorMessage } from '../../shared/safe-error.js';
import type { RendererApi } from '../renderer-api.js';
import type { NotificationType, NotificationOptions } from '../notifications.js';
import type { OptimizationLoopUI, OptimizationFix } from '../gui-optimization-loop.js';
import type { BenchmarkLabUI } from '../gui-benchmark-lab.js';
import { parseOptimizationFix } from '../gui-optimization-loop.js';

function firstRecommendedFix(value: unknown): OptimizationFix | null {
  const recommendation = asRecord(value);
  const rows = recommendation?.recommendations;
  if (!Array.isArray(rows)) return null;
  return parseOptimizationFix(asRecord(rows[0])?.fix);
}

function nestedRecord(record: Record<string, unknown> | null, key: string): Record<string, unknown> | null {
  return asRecord(record?.[key]);
}

export interface OptimizationActionsHost {
  readonly api: RendererApi;
  readonly optimizationUI: OptimizationLoopUI;
  readonly benchmarkLabUI: BenchmarkLabUI;
  _lastOptimizationMeasure: Record<string, unknown> | null;
  _lastOptimizationRecommend: Record<string, unknown> | null;
  _lastOptimizationFix: OptimizationFix | null;
  showNotification(message: string, type?: NotificationType, options?: NotificationOptions): number;
  reloadData(): Promise<void>;
  switchTab(tab: string, target: Element | null): void;
}

export interface OptimizationActionsMethods {
  optimizationMeasure(): Promise<void>;
  optimizationRecommend(): Promise<void>;
  optimizationPreview(): Promise<void>;
  optimizationApply(): Promise<void>;
  optimizationVerify(): Promise<void>;
  optimizationRollback(): Promise<void>;
  optimizationHistory(): Promise<void>;
  optimizationFullCycle(): Promise<void>;
  optimizationRegression(): Promise<void>;
  optimizationBisect(): Promise<void>;
  optimizationProviders(): Promise<void>;
  benchmarkQuick(): Promise<void>;
  benchmarkFull(): Promise<void>;
  benchmarkVerify(): Promise<void>;
  benchmarkThermalSoak(): Promise<void>;
  benchmarkProfileAb(): Promise<void>;
  optimizationBootLab(): Promise<void>;
}

export const optimizationActionsMixin: OptimizationActionsMethods & ThisType<OptimizationActionsHost & OptimizationActionsMethods> = {
  async optimizationMeasure(): Promise<void> {
    try {
      const response = await this.api.optimizationLoopMeasure();
      const result = asRecord(response);
      this.optimizationUI.setContext({ measure: response });
      this._lastOptimizationMeasure = result;
      const workload = nestedRecord(result, 'workload');
      this.showNotification(`Measured workload: ${textValue(workload?.primary, 128) ?? 'unknown'}`, 'success');
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationRecommend(): Promise<void> {
    try {
      const response = await this.api.optimizationLoopRecommend();
      const result = asRecord(response);
      this.optimizationUI.setContext({ recommend: response, measure: result?.measure ?? this._lastOptimizationMeasure });
      this._lastOptimizationRecommend = result;
      const recommendations = Array.isArray(result?.recommendations) ? result.recommendations : [];
      const count = recommendations.length;
      await this.optimizationUI.handleRecommendResult(response);
      const automation = nestedRecord(result, 'automation');
      const fired = Array.isArray(automation?.fired) ? automation.fired : [];
      if (fired.length === 0) {
        this.showNotification(count ? `${count} recommendation(s) ready` : 'No recommendations', count ? 'success' : 'info');
      }
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationPreview(): Promise<void> {
    try {
      const fix = this.optimizationUI.state.fix
        ?? this._lastOptimizationFix
        ?? firstRecommendedFix(this._lastOptimizationRecommend)
        ?? { type: 'applyProfile', params: { profileKey: 'balanced' } };
      await this.optimizationUI.previewFix(fix);
      this._lastOptimizationFix = fix;
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationApply(): Promise<void> {
    try {
      const fix = this.optimizationUI.state.fix
        ?? this._lastOptimizationFix
        ?? firstRecommendedFix(this._lastOptimizationRecommend);
      if (!fix) {
        this.showNotification('Run Recommend or Preview first', 'warning');
        return;
      }
      const preview = await this.api.optimizationLoopPreview(fix);
      await this.optimizationUI.showDryRunModal(preview, fix);
      this._lastOptimizationFix = fix;
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationVerify(): Promise<void> {
    try {
      const sessionId = textValue(this._lastOptimizationMeasure?.sessionId, 256);
      const result = asRecord(await this.api.optimizationLoopVerify(sessionId));
      const benchVerdict = nestedRecord(result, 'benchVerdict');
      const verdict = textValue(benchVerdict?.message, 1000) ?? textValue(benchVerdict?.verdict, 128) ?? 'complete';
      this.showNotification(`Verify: ${verdict}`, benchVerdict?.verdict === 'regressed' ? 'warning' : 'success');
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationRollback(): Promise<void> {
    try {
      const result = asRecord(await this.api.optimizationLoopRollback());
      if (result?.success === true) {
        this.showNotification('Rolled back last change', 'success');
        await this.reloadData();
      } else {
        this.showNotification(textValue(result?.error, 2000) ?? 'Nothing to roll back', 'info');
      }
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationHistory(): Promise<void> {
    try {
      const history = asRecord(await this.api.optimizationLoopHistory(30));
      const count = Array.isArray(history?.entries) ? history.entries.length : 0;
      this.switchTab('governance', document.querySelector('.tab-btn[data-tab="governance"]'));
      this.showNotification(`${count} optimisation(s) in history`, 'info');
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationFullCycle(): Promise<void> {
    try {
      const fix = this._lastOptimizationFix
        ?? firstRecommendedFix(this._lastOptimizationRecommend)
        ?? { type: 'applyProfile', params: { profileKey: 'balanced' } };
      const result = asRecord(await this.api.optimizationLoopFullCycle(fix));
      if (result?.success === true) {
        this.showNotification('Full optimisation cycle succeeded', 'success');
        await this.reloadData();
      } else {
        const rollback = nestedRecord(result, 'rollback');
        const abortedAt = textValue(result?.abortedAt, 128);
        const msg = rollback?.success === true
          ? 'Regression detected — rolled back automatically'
          : (abortedAt ? `Aborted at ${abortedAt}` : 'Cycle finished with issues');
        this.showNotification(msg, 'warning');
      }
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationRegression(): Promise<void> {
    try {
      const report = asRecord(await this.api.optimizationLoopRegression());
      const regressions = Array.isArray(report?.regressions)
        ? report.regressions.length > 0
        : finiteNumber(report?.regressions) > 0;
      this.showNotification(
        textValue(report?.recommendation, 2000) ?? 'Regression scan complete',
        regressions ? 'warning' : 'info',
      );
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationBisect() {
    try {
      await this.optimizationUI.showBisectModal();
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async optimizationProviders() {
    try {
      const providers = await this.api.optimizationLoopProviders();
      const count = Array.isArray(providers) ? providers.length : 0;
      this.showNotification(`${count} optimisation provider(s) available`, 'info');
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  },

  async benchmarkQuick() {
    await this.benchmarkLabUI.runSuite('quick');
  },

  async benchmarkFull() {
    await this.benchmarkLabUI.runSuite('full');
  },

  async benchmarkVerify() {
    await this.benchmarkLabUI.runSuite('verify');
  },

  async benchmarkThermalSoak() {
    await this.benchmarkLabUI.runThermalSoak();
  },

  async benchmarkProfileAb() {
    await this.benchmarkLabUI.runProfileAb();
  },

  async optimizationBootLab(): Promise<void> {
    try {
      const lab = asRecord(await this.api.optimizationLoopBootLab());
      const slowestUnits = Array.isArray(lab?.slowestUnits) ? lab.slowestUnits : [];
      const slow = slowestUnits.slice(0, 2)
        .flatMap((candidate: unknown) => {
          const unit = textValue(asRecord(candidate)?.unit, 256);
          return unit ? [unit] : [];
        })
        .join(', ');
      const totalMs = typeof lab?.totalMs === 'number' && Number.isFinite(lab.totalMs) ? Math.max(0, lab.totalMs) : null;
      const regression = nestedRecord(lab, 'regression');
      const regressed = regression?.regressed === true;
      const msg = totalMs != null
        ? `Boot ${totalMs} ms${slow ? ` — slowest: ${slow}` : ''}${regressed ? ' (regressed)' : ''}`
        : 'Boot analysis unavailable';
      this.showNotification(msg, regressed ? 'warning' : 'info');
    } catch (error) {
      this.showNotification(sanitizeErrorMessage(error), 'error');
    }
  }
};
