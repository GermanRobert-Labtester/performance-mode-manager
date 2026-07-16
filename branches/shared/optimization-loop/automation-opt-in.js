// Automation auto-apply opt-in — pure decision helpers (testable without Electron).

export function shouldAutoApplyAutomation({
  autoApplyEnabled = false,
  firedCount = 0,
  primary = null,
} = {}) {
  if (!autoApplyEnabled || firedCount < 1 || !primary?.action) {
    return { apply: false, reason: 'opt_in_off_or_no_rule' };
  }
  return {
    apply: true,
    fix: primary.action,
    ruleId: primary.rule?.id ?? null,
    reason: primary.reason ?? null,
  };
}

export function parseAutomationOptIn(value) {
  return value === true || value === 'true' || value === '1';
}