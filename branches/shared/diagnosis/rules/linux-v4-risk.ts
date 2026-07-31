import type { DiagnosisContext, Finding } from '../finding.js';

export function linuxV4RiskRule(context: Pick<DiagnosisContext, 'linuxV4'>): Finding[] {
  const v4 = context.linuxV4;
  const tls = v4?.crossSubsystem?.tls;
  const sandbox = v4?.crossSubsystem?.sandbox;
  const health = v4?.crossSubsystem?.health;

  const target =
    [tls, sandbox].find((t) => t && (t.status === 'error' || t.status === 'warning')) ??
    (health?.level === 'critical' || health?.level === 'warning'
      ? {
          status: health.level === 'critical' ? 'error' : 'warning',
          narrative: `V4 health score ${health.score}`,
          data: health,
          recommendations: [],
        }
      : null);

  if (
    !target ||
    target.status === 'ok' ||
    target.status === 'unavailable' ||
    target.status === 'info'
  ) {
    return [];
  }

  const score = target.data?.score ?? health?.score;
  const level = target.status === 'error' || (score != null && score < 50) ? 'critical' : 'warning';
  const recs = (target.recommendations ?? []).slice(0, 3);

  return [
    {
      id: 'linux-v4-cross-risk',
      severity: level,
      title: 'Linux V4 security/infrastructure risk elevated',
      detail: target.narrative ?? `Aggregated V4 posture score: ${score ?? 'unknown'}`,
      suggestedFix: {
        type: 'navigate',
        target: 'nav.linuxV4',
        label: recs[0] ?? 'Open Linux V4 dashboard',
      },
    },
  ];
}

export default linuxV4RiskRule;
