// Typed guided rollback with human-readable explanation.

import type { FailureClassification } from './failure-classifier.js';
import type { SnapshotValue } from '../verification/pre-action-snapshot.js';

export interface RollbackFix {
  readonly type: string;
  readonly params?: {
    readonly key?: unknown;
    readonly name?: unknown;
    readonly value?: unknown;
    readonly profileKey?: unknown;
  };
}

export interface RollbackExplanationInput {
  readonly fix?: RollbackFix | null;
  readonly verification?: { readonly results?: readonly { readonly status?: string; readonly message?: string }[] } | null;
  readonly preSnapshot?: unknown;
  readonly rollback?: { readonly restored?: readonly { readonly key: string; readonly value: SnapshotValue }[] } | null;
  readonly failure?: Pick<FailureClassification, 'reason' | 'strategies'> | null;
}

export function buildRollbackExplanation({ fix, verification, preSnapshot: _preSnapshot, rollback, failure }: RollbackExplanationInput) {
  const target = fix?.params?.key ?? fix?.params?.name ?? fix?.type;
  const attempted = describeAttempt(fix);
  const wentWrong = verification?.results?.find(r => r.status === 'fail')?.message
    ?? failure?.reason
    ?? 'Verification failed';
  const restored = (rollback?.restored ?? []).map(r => `${r.key}=${r.value}`).join(', ') || 'pre-action values';

  return {
    attempted,
    wentWrong,
    whyFailed: failure?.reason ?? inferWhy(wentWrong),
    restored,
    alternatives: failure?.strategies ?? [
      'Review glossary for safe parameter range',
      'Try Safe Mode Test before re-applying',
    ],
    dialog: [
      `What was attempted: ${attempted}`,
      `What went wrong: ${wentWrong}`,
      `Why it failed: ${failure?.reason ?? inferWhy(wentWrong)}`,
      `What was restored: ${restored}`,
      `Alternative approaches: ${(failure?.strategies ?? []).join('; ')}`,
    ],
    target,
  };
}

const ATTEMPT_DESCRIPTORS: Readonly<Record<string, (p: Readonly<Record<string, unknown>>) => string>> = {
  applySetting: (p) => `Applied sysctl ${p.key}=${p.value}`,
  maskService: (p) => `Masked service ${p.name}`,
  setEpp: (p) => `Set EPP to ${p.value}`,
  applyProfile: (p) => `Applied profile ${p.profileKey}`,
};

function describeAttempt(fix: RollbackFix | null | undefined): string {
  if (!fix) return 'Unknown action';
  const describe = ATTEMPT_DESCRIPTORS[fix.type];
  return describe ? describe(fix.params ?? {}) : `${fix.type}`;
}

function inferWhy(msg: string): string {
  if (/einval/i.test(msg)) return 'Kernel rejected the value for this version';
  if (/eperm/i.test(msg)) return 'Insufficient privileges';
  return 'Postcondition check did not pass';
}

export default { buildRollbackExplanation };
