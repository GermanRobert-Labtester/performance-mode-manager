// Trust ledger badges for applied optimisations.

export const BADGES = Object.freeze({
  verified: { emoji: '🟢', label: 'Verified', description: 'All postconditions passed' },
  partial: { emoji: '🟡', label: 'Partial', description: 'Soft warnings, no hard failures' },
  unverified: { emoji: '🔴', label: 'Unverified', description: 'Verification failed or rollback applied' },
  pending: { emoji: '⏳', label: 'Pending', description: 'Deferred — awaiting reboot' },
  stress_tested: { emoji: '✅', label: 'Stress-tested', description: 'Survived safe-mode stress harness' },
});

export function badgeForVerification(result, { deferred = false, stressTested = false } = {}) {
  if (deferred) return 'pending';
  if (stressTested && result?.passed) return 'stress_tested';
  return result?.badge ?? 'unverified';
}

export function renderBadge(badgeId) {
  const b = BADGES[badgeId] ?? BADGES.unverified;
  return `${b.emoji} ${b.label}`;
}

export function renderVerificationWidget(verification) {
  if (!verification?.results?.length) return ['No verification conditions defined.'];
  const lines = verification.results.map(r => {
    const icon = r.status === 'pass' ? '✅' : r.status === 'partial' ? '⚠️' : '❌';
    return `[${icon}] ${r.message}`;
  });
  lines.push(verification.summary ?? '');
  return lines;
}

export default { BADGES, badgeForVerification, renderBadge, renderVerificationWidget };