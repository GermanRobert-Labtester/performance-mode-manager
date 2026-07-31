import type { DiagnosisContext, Finding } from '../finding.js';

export function linuxV3RiskRule(context: DiagnosisContext): Finding[] {
  const v3 = context.linuxV3;
  const memSafety = v3?.features?.[200] ?? v3?.crossSubsystem?.features?.[200];
  const encryption = v3?.features?.[195] ?? v3?.crossSubsystem?.features?.[195];
  const target =
    memSafety?.status === 'error' || memSafety?.status === 'warning' ? memSafety : encryption;
  if (
    !target ||
    target.status === 'ok' ||
    target.status === 'unavailable' ||
    target.status === 'info'
  ) {
    return [];
  }

  const score = target.data?.score ?? target.data?.riskScore;
  const level =
    (typeof score === 'number' && score >= 60) || target.status === 'error'
      ? 'critical'
      : 'warning';
  const recs = (target.recommendations ?? []).slice(0, 3);

  return [
    {
      id: 'linux-v3-cross-risk',
      severity: level,
      title: 'Linux V3 cross-subsystem risk elevated',
      detail: target.narrative ?? `Aggregated V3 posture score: ${score ?? 'unknown'}`,
      suggestedFix: recs[0]
        ? {
            type: 'navigate',
            target: 'nav.linuxV3',
            label: recs[0],
          }
        : {
            type: 'navigate',
            target: 'nav.linuxV3',
            label: 'Open Linux V3 dashboard for synthesis reports',
          },
    },
  ];
}
