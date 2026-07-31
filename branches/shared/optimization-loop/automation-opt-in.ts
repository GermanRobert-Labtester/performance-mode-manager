// Automation auto-apply opt-in — pure decision helpers (testable without Electron).

interface AutomationPrimary {
  readonly action?: unknown;
  readonly rule?: { readonly id?: unknown } | null;
  readonly reason?: unknown;
}

interface AutomationDecisionInput {
  readonly autoApplyEnabled?: boolean;
  readonly firedCount?: number;
  readonly primary?: AutomationPrimary | null;
}

export type AutomationDecision =
  | { readonly apply: false; readonly reason: 'opt_in_off_or_no_rule' }
  | {
    readonly apply: true;
    readonly fix: unknown;
    readonly ruleId: unknown;
    readonly reason: unknown;
  };

export function shouldAutoApplyAutomation({
  autoApplyEnabled = false,
  firedCount = 0,
  primary = null,
}: AutomationDecisionInput = {}): AutomationDecision {
  if (!autoApplyEnabled || firedCount < 1 || primary?.action === undefined) {
    return { apply: false, reason: 'opt_in_off_or_no_rule' };
  }
  return {
    apply: true,
    fix: primary.action,
    ruleId: primary.rule?.id ?? null,
    reason: primary.reason ?? null,
  };
}

export function parseAutomationOptIn(value: unknown): boolean {
  return value === true || value === 'true' || value === '1';
}
