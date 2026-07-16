export function linuxV7RiskRule(context) {
  const v7 = context.linuxV7;
  const health = v7?.crossSubsystem?.health;
  const tracing = v7?.crossSubsystem?.tracing;
  const signals = v7?.crossSubsystem?.signals ?? [];

  const target = [tracing].find(t => t && (t.status === 'error' || t.status === 'warning'))
    ?? (health?.level === 'critical' || health?.level === 'warning'
      ? {
        status: health.level === 'critical' ? 'error' : 'warning',
        narrative: `V7 health score ${health.score}`,
        data: health,
        recommendations: signals.slice(0, 3).map(s => s.narrative).filter(Boolean),
      }
      : null);

  if (!target || target.status === 'ok' || target.status === 'unavailable' || target.status === 'info') {
    return [];
  }

  const score = target.data?.score ?? health?.score;
  const level = target.status === 'error' || (score != null && score < 50) ? 'critical' : 'warning';
  const recs = (target.recommendations ?? []).slice(0, 3);

  return [{
    id: 'linux-v7-cross-risk',
    severity: level,
    title: 'Linux V7 developer-tools risk elevated',
    detail: target.narrative ?? `Aggregated V7 posture score: ${score ?? 'unknown'}`,
    suggestedFix: {
      type: 'navigate',
      target: 'nav.linuxV7',
      label: recs[0] ?? 'Open Linux V7 dashboard',
    },
  }];
}

export default linuxV7RiskRule;
