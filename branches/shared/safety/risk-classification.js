// Risk taxonomy for settings changes — safe through potentially destabilizing.

export const RISK_CLASSES = Object.freeze([
  'safe',
  'elevated',
  'experimental',
  'reboot_required',
  'potentially_destabilizing',
]);

const FIX_RISK = Object.freeze({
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

const PROFILE_RISK = Object.freeze({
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

/**
 * @param {object} fix - { type, params }
 * @returns {typeof RISK_CLASSES[number]}
 */
export function classifyFixRisk(fix) {
  if (!fix || typeof fix !== 'object') return 'potentially_destabilizing';
  const base = FIX_RISK[fix.type] ?? 'elevated';
  if (fix.type === 'applyProfile') {
    const key = fix.params?.profileKey;
    return PROFILE_RISK[key] ?? base;
  }
  if (fix.type === 'applySetting') {
    const key = fix.params?.key ?? '';
    if (/panic|watchdog|sched_rt|kernel\./i.test(key)) return 'potentially_destabilizing';
    if (/vm\.|net\./i.test(key)) return 'elevated';
    return 'safe';
  }
  if (fix.type === 'maskService') return 'potentially_destabilizing';
  return base;
}

/**
 * @param {object} profile - profile definition from core-profiles
 * @param {string} [profileKey]
 */
export function classifyProfileRisk(profile, profileKey = null) {
  if (profileKey && PROFILE_RISK[profileKey]) return PROFILE_RISK[profileKey];
  const settings = profile?.settings ?? {};
  if (Object.keys(settings).some(k => DESTABILIZING_KEYS.has(k))) {
    return 'potentially_destabilizing';
  }
  if ((profile?.services?.length ?? 0) > 6 || (profile?.processes?.length ?? 0) > 4) {
    return 'elevated';
  }
  return 'safe';
}

export function riskRequiresConfirmation(risk) {
  return risk !== 'safe';
}

export function riskSummary(risk) {
  const labels = {
    safe: 'Safe — reversible runtime tweak',
    elevated: 'Elevated — affects power, I/O, or services',
    experimental: 'Experimental — may behave differently across kernels',
    reboot_required: 'Reboot required — persists across boot',
    potentially_destabilizing: 'Potentially destabilizing — may affect stability or boot',
  };
  return labels[risk] ?? labels.elevated;
}

export default {
  RISK_CLASSES,
  classifyFixRisk,
  classifyProfileRisk,
  riskRequiresConfirmation,
  riskSummary,
};