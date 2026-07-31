import type { DiagnosisContext, Finding } from '../finding.js';

export function governorMismatchRule(context: DiagnosisContext): Finding[] {
  const governor = context.intelligence?.cpuThermal?.governor;
  if (!governor || governor.matches || !governor.recommended) return [];
  return [
    {
      id: 'governor-mismatch',
      severity: 'info',
      category: 'cpu',
      title: `CPU governor is ${governor.current}, recommended ${governor.recommended}`,
      detail:
        governor.reason ?? 'Power source, profile, and thermals suggest a different governor.',
      suggestedFix: {
        label: 'Apply recommended governor for current context',
        type: 'applyContextGovernor',
        params: {},
      },
    },
  ];
}
