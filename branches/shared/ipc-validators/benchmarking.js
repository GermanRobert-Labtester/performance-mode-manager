const SUITE_MODES = new Set(['quick', 'full', 'verify', 'cpu', 'memory', 'storage', 'network', 'compilation', 'appLaunch', 'thermalSoak']);

export function asBenchmarkSuiteMode(value) {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SUITE_MODES.has(mode) ? mode : null;
}

export function asBenchmarkSuiteOptions(value) {
  if (value == null) return {};
  if (typeof value !== 'object') return null;
  const mode = asBenchmarkSuiteMode(value.mode ?? value.suite ?? 'quick') ?? 'quick';
  const label = typeof value.label === 'string' ? value.label.slice(0, 64) : mode;
  const skipSlow = value.skipSlow === true;
  const remoteHosts = Array.isArray(value.remoteHosts)
    ? value.remoteHosts.filter(h => typeof h === 'string').slice(0, 4)
    : undefined;
  const appLaunch = value.appLaunch && typeof value.appLaunch === 'object'
    ? {
      command: typeof value.appLaunch.command === 'string' ? value.appLaunch.command : 'true',
      args: Array.isArray(value.appLaunch.args) ? value.appLaunch.args.map(String).slice(0, 8) : [],
    }
    : undefined;
  return { mode, label, skipSlow, remoteHosts, appLaunch };
}

export function asProfileAbOptions(value) {
  if (value == null) return { profiles: ['balanced', 'performance'], runsPerProfile: 2 };
  if (typeof value !== 'object') return null;
  const profiles = Array.isArray(value.profiles)
    ? value.profiles.filter(p => typeof p === 'string').slice(0, 6)
    : ['balanced', 'performance'];
  const runsPerProfile = Number(value.runsPerProfile);
  return {
    profiles: profiles.length ? profiles : ['balanced', 'performance'],
    runsPerProfile: Number.isFinite(runsPerProfile) ? Math.max(1, Math.min(6, runsPerProfile)) : 2,
    settleMs: Number.isFinite(Number(value.settleMs)) ? Math.max(0, Number(value.settleMs)) : 1500,
  };
}