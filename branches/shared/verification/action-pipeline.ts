// Full action pipeline: pre-snapshot → execute → verify → log → watchdog.

import actionLog from '../audit/action-log-service.js';
import type { ActionLogInput } from '../audit/action-log-service.js';
import { classifyFailure } from '../recovery/failure-classifier.js';
import { buildRollbackExplanation } from '../recovery/guided-rollback.js';
import { cloneJsonRecord, isJsonObject, type JsonRecord } from '../safe-json.js';
import { RealKernelInterface, type KernelInterface } from '../testing/kernel-interface.js';
import { mapFixTypeToActionType } from './verification-contracts.js';
import { capturePreActionSnapshot, restoreFromPreSnapshot } from './pre-action-snapshot.js';
import { runVerification, type VerificationResult } from './verification-runner.js';
import { badgeForVerification, type BadgeId } from './verification-badges.js';
import { SideEffectWatchdog } from './side-effect-watchdog.js';
import DeferredVerificationService from './deferred-verification.js';

export interface ActionFix {
  type: string;
  params?: JsonRecord;
}

interface ActionLogger {
  append: (entry: ActionLogInput) => Promise<{ id: unknown }>;
}

export interface ActionPipelineOptions {
  kernel?: KernelInterface;
  log?: ActionLogger;
  executeFn: (fix: ActionFix) => unknown | Promise<unknown>;
  deferred?: DeferredVerificationService | null;
}

export interface PipelineRunOptions {
  userConfirmed?: boolean;
  label?: string;
}

type ActionOutcome = 'unknown' | 'success' | 'failure' | 'partial';

export class ActionPipeline {
  declare kernel: KernelInterface;
  declare log: ActionLogger;
  declare executeFn: (fix: ActionFix) => unknown | Promise<unknown>;
  declare deferred: DeferredVerificationService;
  declare watchdog: SideEffectWatchdog;

  constructor({
    kernel = new RealKernelInterface(),
    log = actionLog,
    executeFn,
    deferred = null,
  }: ActionPipelineOptions) {
    this.kernel = kernel;
    this.log = log;
    this.executeFn = executeFn;
    this.deferred = deferred ?? new DeferredVerificationService({ kernel });
    this.watchdog = new SideEffectWatchdog({ kernel });
  }

  async run(fix: ActionFix, { userConfirmed = true, label = 'action' }: PipelineRunOptions = {}) {
    const params = cloneJsonRecord(fix.params ?? {}) ?? {};
    const { actionType, spec } = mapFixTypeToActionType(fix.type, params);
    const preSnapshot = spec ? await capturePreActionSnapshot(spec, params, this.kernel) : null;

    const executed = await executeAction(this.executeFn, fix, params);
    let { outcome, failure } = executed;
    const { executeResult } = executed;
    let verification: VerificationResult | null = null;
    let rollback: Awaited<ReturnType<typeof restoreFromPreSnapshot>> | null = null;

    if (spec && outcome === 'success') {
      const post = await postExecuteVerify(this, {
        fix, actionType, spec, params, preSnapshot,
      });
      verification = post.verification;
      rollback = post.rollback;
      outcome = post.outcome;
      failure = post.failure ?? failure;
    }

    if (outcome === 'failure' && !failure) {
      const error = isJsonObject(executeResult) ? executeResult.error : executeResult;
      failure = classifyFailure(error, executeResult ?? {});
    }

    const badge: BadgeId = badgeForVerification(verification, {
      deferred: Boolean(spec?.deferred && outcome === 'success'),
    });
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
      // L-11: fail closed on explicit verification failure; missing verification
      // is allowed (some actions have no post-check). Prefer === true over !== false.
      success: outcome === 'success' && (verification == null || verification.passed === true),
      outcome,
      verification,
      badge,
      rollback,
      failure,
      logId: typeof entry.id === 'string' ? entry.id : String(entry.id),
      executeResult,
    };
  }
}

async function executeAction(
  executeFn: (fix: ActionFix) => unknown | Promise<unknown>,
  fix: ActionFix,
  params: JsonRecord,
): Promise<{ outcome: ActionOutcome; executeResult: unknown; failure: unknown }> {
  try {
    const executeResult = await executeFn({ ...fix, params });
    const outcome: ActionOutcome =
      isJsonObject(executeResult) && executeResult.success === false ? 'failure' : 'success';
    return { outcome, executeResult, failure: null };
  } catch (error) {
    const executeResult = {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
    return {
      outcome: 'failure',
      executeResult,
      failure: classifyFailure(error, executeResult),
    };
  }
}

async function postExecuteVerify(
  pipeline: ActionPipeline,
  args: {
    fix: ActionFix;
    actionType: string;
    spec: NonNullable<ReturnType<typeof mapFixTypeToActionType>['spec']>;
    params: JsonRecord;
    preSnapshot: Awaited<ReturnType<typeof capturePreActionSnapshot>> | null;
  },
): Promise<{
  verification: VerificationResult | null;
  rollback: Awaited<ReturnType<typeof restoreFromPreSnapshot>> | null;
  outcome: ActionOutcome;
  failure: unknown;
}> {
  const { fix, actionType, spec, params, preSnapshot } = args;
  if (spec.deferred) {
    await pipeline.deferred.enqueue({ actionId: actionType, actionType, spec, preSnapshot, params });
    return {
      verification: {
        passed: true,
        badge: 'pending',
        results: [],
        hardFailures: 0,
        softWarnings: 0,
        summary: 'Deferred until reboot',
      },
      rollback: null,
      outcome: 'success',
      failure: null,
    };
  }

  const baseline = await pipeline.watchdog.baseline();
  const verification = await runVerification(spec, {
    kernel: pipeline.kernel,
    params,
    preSnapshot,
  });
  let rollback: Awaited<ReturnType<typeof restoreFromPreSnapshot>> | null = null;
  let outcome: ActionOutcome = 'success';
  let failure: unknown = null;

  if (!verification.passed && spec.rollbackOnFail) {
    rollback = await restoreFromPreSnapshot(preSnapshot, pipeline.kernel);
    outcome = 'partial';
    failure = buildRollbackExplanation({
      fix,
      verification,
      preSnapshot,
      rollback,
      failure: null,
    });
  }

  pipeline.watchdog
    .watch(actionType, {
      windowSec: spec.watchdogSec,
      baseline,
      onSideEffect: (event) => {
        pipeline.log
          .append({
            actionType,
            target: params.key ?? params.name ?? fix.type,
            outcome: 'side_effect',
            metadata: event,
          })
          .catch(() => undefined);
      },
    })
    .catch(() => undefined);

  return { verification, rollback, outcome, failure };
}

export default ActionPipeline;
