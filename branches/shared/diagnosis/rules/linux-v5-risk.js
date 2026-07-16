export function linuxV5RiskRule(context) {
  const v5 = context.linuxV5;
  const health = v5?.crossSubsystem?.health;
  const storage = v5?.crossSubsystem?.storage;
  const signals = v5?.crossSubsystem?.signals ?? [];

  const target = [storage].find(t => t && (t.status === 'error' || t.status === 'warning'))
    ?? (health?.level === 'critical' || health?.level === 'warning'
      ? {
        status: health.level === 'critical' ? 'error' : 'warning',
        narrative: `V5 health score ${health.score}`,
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
    id: 'linux-v5-cross-risk',
    severity: level,
    title: 'Linux V5 infrastructure risk elevated',
    detail: target.narrative ?? `Aggregated V5 posture score: ${score ?? 'unknown'}`,
    suggestedFix: {
      type: 'navigate',
      target: 'nav.linuxV5',
      label: recs[0] ?? 'Open Linux V5 dashboard',
    },
  }];
}

export default linuxV5RiskRule;
