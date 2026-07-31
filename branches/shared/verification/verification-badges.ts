// Trust ledger badges for applied optimisations.

import type { PostconditionResult, VerificationResult } from './verification-runner.js';

export const BADGES = Object.freeze({
  verified: { emoji: '🟢', label: 'Verified', description: 'All postconditions passed' },
  partial: { emoji: '🟡', label: 'Partial', description: 'Soft warnings, no hard failures' },
  unverified: {
    emoji: '🔴',
    label: 'Unverified',
    description: 'Verification failed or rollback applied',
  },
  pending: { emoji: '⏳', label: 'Pending', description: 'Deferred — awaiting reboot' },
  stress_tested: {
    emoji: '✅',
    label: 'Stress-tested',
    description: 'Survived safe-mode stress harness',
  },
});

export type BadgeId = keyof typeof BADGES;

export interface BadgeOptions {
  deferred?: boolean;
  stressTested?: boolean;
}

function isBadgeId(value: unknown): value is BadgeId {
  return typeof value === 'string' && Object.hasOwn(BADGES, value);
}

export function badgeForVerification(
  result: Pick<VerificationResult, 'passed' | 'badge'> | null | undefined,
  { deferred = false, stressTested = false }: BadgeOptions = {},
): BadgeId {
  if (deferred) return 'pending';
  if (stressTested && result?.passed) return 'stress_tested';
  return result?.badge ?? 'unverified';
}

export function renderBadge(badgeId: unknown): string {
  const badge = isBadgeId(badgeId) ? BADGES[badgeId] : BADGES.unverified;
  return `${badge.emoji} ${badge.label}`;
}

export function renderVerificationWidget(
  verification: {
    readonly results: readonly Pick<PostconditionResult, 'status' | 'message'>[];
    readonly summary?: string;
  } | null | undefined,
): string[] {
  if (!verification?.results.length) return ['No verification conditions defined.'];
  const lines = verification.results.map((result) => {
    const icon = result.status === 'pass' ? '✅' : result.status === 'partial' ? '⚠️' : '❌';
    return `[${icon}] ${result.message}`;
  });
  lines.push(verification.summary ?? '');
  return lines;
}

export default { BADGES, badgeForVerification, renderBadge, renderVerificationWidget };
