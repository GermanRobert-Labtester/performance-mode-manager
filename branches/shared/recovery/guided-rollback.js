// Guided rollback with human-readable explanation.

export function buildRollbackExplanation({ fix, verification, preSnapshot: _preSnapshot, rollback, failure }) {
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

function describeAttempt(fix) {
  if (!fix) return 'Unknown action';
  const p = fix.params ?? {};
  if (fix.type === 'applySetting') return `Applied sysctl ${p.key}=${p.value}`;
  if (fix.type === 'maskService') return `Masked service ${p.name}`;
  if (fix.type === 'setEpp') return `Set EPP to ${p.value}`;
  if (fix.type === 'applyProfile') return `Applied profile ${p.profileKey}`;
  return `${fix.type}`;
}

function inferWhy(msg) {
  if (/einval/i.test(msg)) return 'Kernel rejected the value for this version';
  if (/eperm/i.test(msg)) return 'Insufficient privileges';
  return 'Postcondition check did not pass';
}

export default { buildRollbackExplanation };