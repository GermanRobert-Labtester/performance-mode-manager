// Warns when a power/CPU-tuning daemon that fights this app's own profile
// application is currently running. SAFE_SERVICES already documents these
// conflicts in prose (see core-profiles.js); this rule turns that into an
// active finding instead of text nobody reads until they open the Services tab.
import tuning from '../../tuning/tuning-service.js';

const CONFLICTING_DAEMON_NAMES = [
  'tuned', 'tuned-ppd', 'tlp', 'auto-cpufreq', 'power-profiles-daemon',
];

export function conflictingDaemonsRule(context) {
  const findings = [];
  for (const service of context.services ?? []) {
    if (!CONFLICTING_DAEMON_NAMES.includes(service.name)) continue;
    if (!service.active) continue;
    findings.push({
      id: `conflicting-daemon-${service.name}`,
      severity: 'warning',
      title: `${service.name} is running alongside this app`,
      detail: `${service.name} manages CPU governor/power settings independently of ` +
        `Performance Mode Manager and can override or fight the profile you've applied. ` +
        `Stop one of the two to avoid them fighting over the same settings.`,
      suggestedFix: {
        label: `Stop ${service.name}`,
        action: () => tuning.stopService(service.name),
      },
    });
  }
  return findings;
}
