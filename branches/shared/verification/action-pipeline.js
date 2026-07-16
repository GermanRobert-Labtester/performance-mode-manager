// Full action pipeline: pre-snapshot → execute → verify → log → watchdog.

import actionLog from '../audit/action-log-service.js';
import { mapFixTypeToActionType } from './verification-contracts.js';
import { capturePreActionSnapshot, restoreFromPreSnapshot } from './pre-action-snapshot.js';
import { runVerification } from './verification-runner.js';
import { badgeForVerification } from './verification-badges.js';
import { SideEffectWatchdog } from './side-effect-watchdog.js';
import { classifyFailure } from '../recovery/failure-classifier.js';
import { buildRollbackExplanation } from '../recovery/guided-rollback.js';
import { RealKernelInterface } from '../testing/kernel-interface.js';
import DeferredVerificationService from './deferred-verification.js';

export class ActionPipeline {
  constructor({
    kernel = new RealKernelInterface(),
    log = actionLog,
    executeFn,
    deferred = null,
  } = {}) {
    this.kernel = kernel;
    this.log = log;
    this.executeFn = executeFn;
    this.deferred = deferred ?? new DeferredVerificationService({ kernel });
    this.watchdog = new SideEffectWatchdog({ kernel });
  }

  async run(fix, { userConfirmed = true, label = 'action' } = {}) {
    const { actionType, spec } = mapFixTypeToActionType(fix.type, fix.params ?? {});
    const params = fix.params ?? {};
    const preSnapshot = spec ? await capturePreActionSnapshot(spec, params, this.kernel) : null;

    let outcome = 'unknown';
    let executeResult = null;
    let verification = null;
    let rollback = null;
    let failure = null;

    try {
      executeResult = await this.executeFn(fix);
      outcome = executeResult?.success === false ? 'failure' : 'success';
    } catch (error) {
      outcome = 'failure';
      executeResult = { success: false, error: error?.message ?? String(error) };
      failure = classifyFailure(error, executeResult);
    }

    if (spec && outcome === 'success' && !spec.deferred) {
      const baseline = await this.watchdog.baseline();
      verification = await runVerification(spec, { kernel: this.kernel, params, preSnapshot });
      if (!verification.passed && spec.rollbackOnFail) {
        rollback = await restoreFromPreSnapshot(preSnapshot, this.kernel);
        outcome = 'partial';
        failure = buildRollbackExplanation({ fix, verification, preSnapshot, rollback });
      }
      this.watchdog.watch(actionType, {
        windowSec: spec.watchdogSec,
        baseline,
        onSideEffect: evt => {
          this.log.append({
            actionType,
            target: params.key ?? params.name ?? fix.type,
            outcome: 'side_effect',
            metadata: evt,
          }).catch(() => {});
        },
      }).catch(() => {});
    } else if (spec?.deferred && outcome === 'success') {
      await this.deferred.enqueue({ actionId: actionType, actionType, spec, preSnapshot, params });
      verification = { passed: true, badge: 'pending', results: [], summary: 'Deferred until reboot' };
    }

    if (outcome === 'failure' && !failure) {
      failure = classifyFailure(executeResult?.error, executeResult);
    }

    const badge = badgeForVerification(verification, { deferred: spec?.deferred && outcome === 'success' });

    const entry = await this.log.append({
      actionType,
      target: params.key ?? params.name ?? params.unit ?? fix.type,
      oldValue: preSnapshot?.values,
      newValue: params,
      userConfirmed,
      autoApplied: !userConfirmed,
      outcome,
      preSnapshot,
      verification,
      verificationBadge: badge,
      rollbackApplied: Boolean(rollback),
      metadata: { executeResult, failure, label },
    });

    return {
      success: outcome === 'success' && (verification?.passed !== false),
      outcome,
      verification,
      badge,
      rollback,
      failure,
      logId: entry.id,
      executeResult,
    };
  }
}

export default ActionPipeline;