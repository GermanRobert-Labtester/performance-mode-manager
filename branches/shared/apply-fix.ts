// Resolves a Diagnosis finding's suggestedFix descriptor into an actual
// Tuning call. Lives outside both diagnosis/ and tuning/ deliberately:
// Diagnosis produces read-only findings and must never call Tuning itself
// (see docs/superpowers/specs/2026-07-14-three-layer-architecture-design.md)
// — this is the coordinator the UI calls once the user has accepted a fix,
// the "UI -> user chooses fix -> Tuning" step in that flow.
import diagnosis from './diagnosis/diagnosis-service.js';
import configSnapshots from './tuning/config-snapshot-service.js';
import { sanitizeErrorMessage } from './safe-path.js';
import { warn as logWarn } from './log.js';
import { asFindingId } from './ipc-validate.js';
import { ActionPipeline } from './verification/action-pipeline.js';
import { mapFixTypeToActionType } from './verification/verification-contracts.js';
import actionLog from './audit/action-log-service.js';
import type { PrivilegedCommandRunner } from './tuning/privileged-file-write.js';
import { cloneJsonRecord, isJsonObject } from './safe-json.js';
import type { BadgeId } from './verification/verification-badges.js';
import type { VerificationResult } from './verification/verification-runner.js';
import { dispatchFix, normalizeFixResult } from './apply-fix-resolvers.js';

export const FIX_TYPES = new Set([
  'stopService', 'startService', 'applySetting', 'applyProfile',
  'applyZramVmTuning', 'applyIoScheduler', 'maskService', 'enableTimer', 'disableZswap',
  'applyContextGovernor', 'applyNetworkSysctl', 'setEpp', 'setCgroupLimits',
  'applyKernelParam',
  'applySwappiness', 'applyOomProtection', 'applyRestorecon', 'applySetsebool', 'applyMinFreeKbytes',
]);

export type FixType = string;

export interface FixDescriptor {
  readonly type: string;
  readonly params?: Readonly<Record<string, unknown>> | null;
}

export interface ApplyFixOptions {
  readonly snapshotLabel?: string;
  readonly userConfirmed?: boolean;
  readonly usePipeline?: boolean;
  readonly verify?: boolean;
  readonly authSession?: PrivilegedCommandRunner | null;
}

export interface FixResult {
  success: boolean;
  error?: string | null;
  needsAuth?: boolean;
  warnings?: readonly string[];
  stdout?: unknown;
  stderr?: unknown;
  code?: number | null;
  path?: string;
  snapshotCaptured?: boolean;
  auditLogged?: boolean;
  verification?: VerificationResult | null;
  badge?: BadgeId;
  rollback?: unknown;
  failure?: unknown;
  logId?: string;
}

export async function resolveFix(
  fix: FixDescriptor | null | undefined,
  { authSession = null }: { authSession?: PrivilegedCommandRunner | null } = {},
): Promise<FixResult> {
  if (!fix || typeof fix !== 'object' || !FIX_TYPES.has(fix.type)) {
    return { success: false, error: `Unknown fix type: ${fix?.type}` };
  }
  // helpers.FixResult uses wider optional fields; cast to this module's FixResult.
  return dispatchFix(fix.type, fix.params ?? {}, authSession) as Promise<FixResult>;
}

export function pipelineEnabled(
  opts: { usePipeline?: boolean; verify?: boolean } = {},
  fix?: FixDescriptor | null,
): boolean {
  if (opts.usePipeline === true || opts.usePipeline === false) {
    return opts.usePipeline;
  }
  if (opts.verify === true || process.env.CODEX_VERIFY === '1') return true;
  return Boolean(fix && mapFixTypeToActionType(fix.type, fix.params ?? {}).spec);
}

async function runPipelineApply(
  fix: FixDescriptor,
  {
    snapshotLabel,
    userConfirmed,
    authSession,
  }: {
    snapshotLabel: string;
    userConfirmed: boolean;
    authSession: PrivilegedCommandRunner | null;
  },
): Promise<FixResult> {
  const pipeline = new ActionPipeline({
    executeFn: async f => {
      const r = await resolveFix(f, { authSession });
      if (r && typeof r === 'object') {
        return {
          ...r,
          success: r.success === true,
          error: r.error ? sanitizeErrorMessage(r.error) : r.error,
        };
      }
      return { success: false, error: 'No result from fix executor' };
    },
  });
  const params = cloneJsonRecord(fix.params ?? {}) ?? {};
  const piped = await pipeline.run({ type: fix.type, params }, { userConfirmed, label: snapshotLabel });
  if (isJsonObject(piped.executeResult)) {
    const executeResult = normalizeFixResult(piped.executeResult);
    const success = piped.success === true && executeResult.success === true;
    return {
      ...executeResult,
      success,
      verification: piped.verification,
      badge: piped.badge,
      rollback: piped.rollback,
      failure: piped.failure,
      logId: piped.logId,
      ...(executeResult.error !== undefined ? { error: executeResult.error } : {}),
    };
  }
  return {
    success: false,
    verification: piped.verification,
    badge: piped.badge,
    rollback: piped.rollback,
    failure: piped.failure,
    logId: piped.logId,
    error: 'No result from fix executor',
  };
}

async function runPlainApply(
  fix: FixDescriptor,
  {
    snapshotLabel,
    userConfirmed,
    authSession,
  }: {
    snapshotLabel: string;
    userConfirmed: boolean;
    authSession: PrivilegedCommandRunner | null;
  },
): Promise<FixResult> {
  let snapshotCaptured = true;
  try {
    await configSnapshots.captureState(snapshotLabel);
  } catch (snapErr) {
    snapshotCaptured = false;
    logWarn('Pre-action snapshot failed:', sanitizeErrorMessage(snapErr));
  }
  const result = await resolveFix(fix, { authSession });
  const explicitSuccess = result?.success === true;
  let auditLogged = true;
  try {
    await actionLog.append({
      actionType: `action.${fix.type}`,
      target: fix.params?.key ?? fix.params?.name ?? fix.params?.profileKey ?? fix.type,
      oldValue: null,
      newValue: fix.params ?? null,
      userConfirmed,
      autoApplied: !userConfirmed,
      outcome: explicitSuccess ? 'success' : 'failure',
      verificationBadge: 'unverified',
      metadata: { executeResult: result, label: snapshotLabel, snapshotCaptured },
    });
  } catch (logErr) {
    auditLogged = false;
    logWarn('Action log append failed:', sanitizeErrorMessage(logErr));
  }

  if (result && typeof result === 'object') {
    return {
      ...result,
      success: explicitSuccess,
      snapshotCaptured,
      auditLogged,
      ...(result.error !== undefined
        ? { error: result.error ? sanitizeErrorMessage(result.error) : result.error }
        : {}),
    };
  }
  return {
    success: false,
    error: 'No result from fix executor',
    snapshotCaptured,
    auditLogged,
  };
}

/**
 * Apply a fix descriptor.
 * Set `usePipeline: true` or `CODEX_VERIFY=1` to run pre-snapshot → verify →
 * watchdog → action log. Default remains a plain apply so existing callers
 * and tests are unchanged.
 */
export async function applyFixDescriptor(
  fix: FixDescriptor | null | undefined,
  {
    snapshotLabel = 'pre-fix',
    userConfirmed = true,
    usePipeline,
    verify,
    authSession = null,
  }: ApplyFixOptions = {},
): Promise<FixResult> {
  try {
    if (!fix || typeof fix !== 'object' || !FIX_TYPES.has(fix.type)) {
      return { success: false, error: `Unknown fix type: ${fix?.type}` };
    }

    const pipelineOptions = {
      ...(usePipeline !== undefined ? { usePipeline } : {}),
      ...(verify !== undefined ? { verify } : {}),
    };
    if (pipelineEnabled(pipelineOptions, fix)) {
      return runPipelineApply(fix, { snapshotLabel, userConfirmed, authSession });
    }
    return runPlainApply(fix, { snapshotLabel, userConfirmed, authSession });
  } catch (e) {
    return { success: false, error: sanitizeErrorMessage(e) };
  }
}

export async function applyDiagnosisFix(
  findingId: unknown,
  opts: ApplyFixOptions = {},
): Promise<FixResult> {
  try {
    const id = asFindingId(findingId);
    if (!id) return { success: false, error: 'Invalid finding id' };
    const findings = await diagnosis.getFindings();
    const finding = findings.find(f => f.id === id);
    if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
    if (!FIX_TYPES.has(finding.suggestedFix.type)) {
      return { success: false, error: `Unknown fix type: ${finding.suggestedFix.type}` };
    }
    return applyFixDescriptor(finding.suggestedFix, {
      snapshotLabel: 'pre-diagnosis-fix',
      authSession: opts.authSession ?? null,
      ...opts,
    });
  } catch (e) {
    return { success: false, error: sanitizeErrorMessage(e) };
  }
}
