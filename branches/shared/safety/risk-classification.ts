// Risk taxonomy for settings changes — safe through potentially destabilizing.

export const RISK_CLASSES = Object.freeze([
  'safe',
  'elevated',
  'experimental',
  'reboot_required',
  'potentially_destabilizing',
] as const);

export type RiskClass = (typeof RISK_CLASSES)[number];

const FIX_RISK: Readonly<Record<string, RiskClass>> = Object.freeze({
  applySetting: 'elevated',
  setEpp: 'elevated',
  applyIoScheduler: 'elevated',
  applyNetworkSysctl: 'elevated',
  setCgroupLimits: 'elevated',
  applyContextGovernor: 'experimental',
  applyZramVmTuning: 'experimental',
  disableZswap: 'experimental',
  stopService: 'elevated',
  startService: 'safe',
  maskService: 'potentially_destabilizing',
  enableTimer: 'elevated',
  applyProfile: 'elevated',
  applyKernelParam: 'reboot_required',
});

const PROFILE_RISK: Readonly<Record<string, RiskClass>> = Object.freeze({
  balanced: 'safe',
  'power-saver': 'safe',
  performance: 'elevated',
  'extreme-power': 'elevated',
  'extreme-performance': 'potentially_destabilizing',
  custom: 'experimental',
});

const DESTABILIZING_KEYS = new Set([
  'disableCStates',
  'disableEnergyState',
  'clearSystemCaches',
  'clearUserCaches',
]);

export interface FixLike {
  readonly type?: string;
  readonly params?: {
    readonly profileKey?: string;
    readonly key?: string;
    readonly [key: string]: unknown;
  } | null;
  readonly [key: string]: unknown;
}

export interface ProfileLike {
  readonly settings?: Record<string, unknown> | null;
  readonly services?: readonly unknown[] | null;
  readonly processes?: readonly unknown[] | null;
  readonly [key: string]: unknown;
}

function classifyApplySettingRisk(key: unknown): RiskClass {
  const keyStr = String(key ?? '');
  if (/panic|watchdog|sched_rt|kernel\./i.test(keyStr)) return 'potentially_destabilizing';
  if (/vm\.|net\./i.test(keyStr)) return 'elevated';
  return 'safe';
}

function classifyApplyProfileRisk(params: FixLike['params'], base: RiskClass): RiskClass {
  const key = params?.profileKey;
  if (typeof key === 'string') {
    const profileRisk = PROFILE_RISK[key];
    if (profileRisk !== undefined) return profileRisk;
  }
  return base;
}

/**
 * Classify a fix descriptor into a risk class.
 */
export function classifyFixRisk(fix: unknown): RiskClass {
  if (!fix || typeof fix !== 'object') return 'potentially_destabilizing';
  const f = fix as FixLike;
  // Prefer ternary over `type && map[type]` so empty-string short-circuit cannot widen RiskClass.
  const base: RiskClass = (f.type ? FIX_RISK[f.type] : undefined) ?? 'elevated';
  if (f.type === 'applyProfile') return classifyApplyProfileRisk(f.params, base);
  if (f.type === 'applySetting') return classifyApplySettingRisk(f.params?.key);
  if (f.type === 'maskService') return 'potentially_destabilizing';
  return base;
}

/**
 * Classify a profile definition (optionally by known key).
 */
export function classifyProfileRisk(profile: unknown, profileKey: string | null = null): RiskClass {
  if (profileKey) {
    const known = PROFILE_RISK[profileKey];
    if (known !== undefined) return known;
  }
  const p = (profile && typeof profile === 'object' ? profile : {}) as ProfileLike;
  const settings = p.settings ?? {};
  if (Object.keys(settings).some(k => DESTABILIZING_KEYS.has(k))) {
    return 'potentially_destabilizing';
  }
  if ((p.services?.length ?? 0) > 6 || (p.processes?.length ?? 0) > 4) {
    return 'elevated';
  }
  return 'safe';
}

export function riskRequiresConfirmation(risk: unknown): boolean {
  return risk !== 'safe';
}

export function riskSummary(risk: unknown): string {
  const labels: Record<RiskClass, string> = {
    safe: 'Safe — reversible runtime tweak',
    elevated: 'Elevated — affects power, I/O, or services',
    experimental: 'Experimental — may behave differently across kernels',
    reboot_required: 'Reboot required — persists across boot',
    potentially_destabilizing: 'Potentially destabilizing — may affect stability or boot',
  };
  if (typeof risk === 'string' && risk in labels) return labels[risk as RiskClass];
  return labels.elevated;
}

export default {
  RISK_CLASSES,
  classifyFixRisk,
  classifyProfileRisk,
  riskRequiresConfirmation,
  riskSummary,
};
