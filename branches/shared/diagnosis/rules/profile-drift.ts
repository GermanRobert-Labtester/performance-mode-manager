// Warns when a setting the currently-selected profile declares no longer
// matches what's actually on the system — i.e. something changed it after
// the profile was applied (manual `cpupower` call, another tool, etc.).
//
// Read-only: only compares values already present in context. The suggested
// fix is data (type + params), not a call into Tuning — see ../../apply-fix.js.

const SETTING_LABELS: Readonly<Record<string, string>> = {
  cpuGovernor: 'CPU governor',
  turbo: 'Turbo boost',
  swappiness: 'Swappiness',
};

import type { DiagnosisContext, Finding } from '../finding.js';

export function profileDriftRule(context: DiagnosisContext): Finding[] {
  const { profile, profileKey, tunableCurrentValues } = context;
  if (!profile || !profileKey || profileKey === 'custom') return [];

  const findings: Finding[] = [];
  for (const [key, declaredValue] of Object.entries(profile.settings || {})) {
    if (!(key in (tunableCurrentValues || {}))) continue;
    const currentValue = tunableCurrentValues[key];
    if (currentValue === null || currentValue === undefined) continue;
    if (currentValue === declaredValue) continue;

    const label = SETTING_LABELS[key] || key;
    findings.push({
      id: `profile-drift-${key}`,
      severity: 'info',
      category: 'profile',
      title: `${label} no longer matches ${profile.name}`,
      detail:
        `${profile.name} sets ${label.toLowerCase()} to ${declaredValue}, but it's ` +
        `currently ${currentValue}. Something changed it after the profile was applied.`,
      suggestedFix: {
        label: `Reapply ${label.toLowerCase()}`,
        type: 'applySetting',
        params: { key, value: declaredValue },
      },
    });
  }
  return findings;
}
