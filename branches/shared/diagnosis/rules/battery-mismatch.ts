// Warns when the selected profile favors performance over battery life while
// the battery is actually low and discharging.
//
// Read-only: only reads context.extendedStats/profileKey/profile. The
// suggested fix is data (type + params), not a call into Tuning — see
// ../../apply-fix.js.

const LOW_BATTERY_THRESHOLD_PERCENT = 20;
const PERFORMANCE_PROFILE_KEYS = new Set(['performance', 'extreme-performance']);

import type { DiagnosisContext, Finding } from '../finding.js';

export function batteryMismatchRule(context: DiagnosisContext): Finding[] {
  const battery = context.extendedStats?.battery;
  const profileKey = context.profileKey;
  if (!battery || battery.status !== 'Discharging') return [];
  if (typeof battery.capacity !== 'number' || battery.capacity > LOW_BATTERY_THRESHOLD_PERCENT)
    return [];
  if (!profileKey) return [];
  if (!PERFORMANCE_PROFILE_KEYS.has(profileKey)) return [];

  const profileName = context.profile?.name ?? profileKey;
  return [
    {
      id: 'battery-mismatch',
      severity: 'warning',
      category: 'battery',
      title: `Battery at ${battery.capacity}% while on ${profileName}`,
      detail:
        `${profileName} favors performance over battery life. At ${battery.capacity}% ` +
        `remaining and discharging, switching to Power Saver will extend runtime.`,
      suggestedFix: {
        label: 'Switch to Power Saver',
        type: 'applyProfile',
        params: { profileKey: 'power-saver' },
      },
    },
  ];
}
