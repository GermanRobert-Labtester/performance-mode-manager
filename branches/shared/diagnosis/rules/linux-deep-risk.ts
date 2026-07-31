import type { DiagnosisContext, Finding } from '../finding.js';

export function linuxDeepRiskRule(context: DiagnosisContext): Finding[] {
  const deep = context.linuxDeep;
  const risk = deep?.features?.[151] ?? deep?.crossSubsystem?.features?.[151];
  if (!risk || risk.status === 'ok' || risk.status === 'unavailable') return [];

  const score = risk.data?.score ?? risk.data?.riskScore;
  const level =
    (typeof score === 'number' && score >= 60) || risk.status === 'error' ? 'critical' : 'warning';
  const recs = (risk.recommendations ?? []).slice(0, 3);

  return [
    {
      id: 'linux-deep-system-risk',
      severity: level,
      title: 'Linux Deep system risk elevated',
      detail: risk.narrative ?? `Aggregated subsystem risk score: ${score ?? 'unknown'}`,
      suggestedFix: recs[0]
        ? {
            type: 'navigate',
            target: 'nav.linuxDeep',
            label: recs[0],
          }
        : {
            type: 'navigate',
            target: 'nav.linuxDeep',
            label: 'Open Linux Deep dashboard for remediation queue',
          },
    },
  ];
}
