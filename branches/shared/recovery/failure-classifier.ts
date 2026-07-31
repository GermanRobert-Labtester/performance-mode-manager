// Typed decision tree for action failure categorisation.

export const FAILURE_CATEGORIES = Object.freeze([
  'permission_denied',
  'value_out_of_range',
  'dependency_not_met',
  'conflict_detected',
  'kernel_too_old',
  'hardware_not_supported',
  'transient_failure',
  'unknown',
] as const);

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export interface FailureClassification {
  readonly category: FailureCategory;
  readonly reason: string;
  readonly strategies: readonly string[];
  readonly recoveryStrategy: string | undefined;
}

function property(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function textProperty(value: unknown, key: string): string {
  const result = property(value, key);
  return typeof result === 'string' ? result : '';
}

const FAILURE_RULES: ReadonlyArray<{
  readonly category: FailureCategory;
  readonly reason: string;
  readonly strategies: readonly string[];
  readonly match: (text: string, code: unknown) => boolean;
}> = [
  {
    category: 'permission_denied',
    reason: 'Permission denied — try pkexec or run with appropriate capability',
    strategies: ['Offer pkexec escalation', 'Explain missing Linux capability'],
    match: (text, code) => code === 'EPERM' || /permission denied|operation not permitted|eacces/.test(text),
  },
  {
    category: 'value_out_of_range',
    reason: 'Kernel rejected the value (EINVAL)',
    strategies: ['Show documented safe range from glossary', 'Suggest nearest valid value'],
    match: (text) => /einval|invalid argument|out of range|value out of range/.test(text),
  },
  {
    category: 'dependency_not_met',
    reason: 'Required dependency is missing or inactive',
    strategies: ['Install or enable dependency with confirmation'],
    match: (text) => /unit.*not found|failed to start|dependency|could not find/.test(text),
  },
  {
    category: 'conflict_detected',
    reason: 'Another tool is managing this setting',
    strategies: ['Show conflicting tool', 'Guide deconfliction steps'],
    match: (text) => /tlp|auto-cpufreq|power-profiles-daemon|conflict|already managed/.test(text),
  },
  {
    category: 'kernel_too_old',
    reason: 'Feature requires a newer kernel',
    strategies: ['Show minimum kernel version', 'Suggest dnf update'],
    match: (text) => /not supported|kernel too old|requires kernel/.test(text),
  },
  {
    category: 'hardware_not_supported',
    reason: 'Hardware or sysfs path not available',
    strategies: ['Gray out feature for this machine', 'Explain hardware limitation'],
    match: (text) => /enoent|no such file|sysfs|not available on this hardware/.test(text),
  },
  {
    category: 'transient_failure',
    reason: 'Transient failure — may succeed on retry',
    strategies: ['Retry up to 3 times with exponential backoff'],
    match: (text) => /timeout|eagain|temporarily unavailable|retry/.test(text),
  },
];

export function classifyFailure(error: unknown, result: unknown = {}): FailureClassification {
  const text = [
    textProperty(error, 'message'),
    textProperty(error, 'stderr'),
    textProperty(result, 'error'),
    textProperty(result, 'stderr'),
    typeof error === 'string' ? error : '',
  ].filter(Boolean).join(' ').toLowerCase();

  const code = property(error, 'code') ?? property(result, 'code');
  const hit = FAILURE_RULES.find(rule => rule.match(text, code));
  if (hit) return build(hit.category, hit.reason, hit.strategies);
  return build('unknown', text || 'Unknown failure', ['Review action log and verification results']);
}

function build(category: FailureCategory, reason: string, strategies: readonly string[]): FailureClassification {
  return { category, reason, strategies, recoveryStrategy: strategies[0] };
}

export default classifyFailure;
