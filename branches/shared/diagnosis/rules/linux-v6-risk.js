export function linuxV6RiskRule(context) {
  const v6 = context.linuxV6;
  const health = v6?.crossSubsystem?.health;
  const peripherals = v6?.crossSubsystem?.peripherals;
  const signals = v6?.crossSubsystem?.signals ?? [];

  const target = [peripherals].find(t => t && (t.status === 'error' || t.status === 'warning'))
    ?? (health?.level === 'critical' || health?.level === 'warning'
      ? {
        status: health.level === 'critical' ? 'error' : 'warning',
        narrative: `V6 health score ${health.score}`,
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
    id: 'linux-v6-cross-risk',
    severity: level,
    title: 'Linux V6 desktop/peripheral risk elevated',
    detail: target.narrative ?? `Aggregated V6 posture score: ${score ?? 'unknown'}`,
    suggestedFix: {
      type: 'navigate',
      target: 'nav.linuxV6',
      label: recs[0] ?? 'Open Linux V6 dashboard',
    },
  }];
}

export default linuxV6RiskRule;
