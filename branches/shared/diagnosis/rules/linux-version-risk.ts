import type { Finding } from '../finding.js';

interface HealthLike {
  readonly level?: string;
  readonly score?: number | null;
}

interface SubsystemLike {
  readonly status?: string;
  readonly narrative?: string | null;
  readonly data?: { readonly score?: number | null } | null;
  readonly recommendations?: readonly string[] | null;
}

interface SignalLike {
  readonly narrative?: string | null;
}

interface CrossSubsystemLike {
  readonly health?: HealthLike | null;
  readonly signals?: readonly SignalLike[] | null;
}

/**
 * Shared Linux V5/V6/V7 cross-subsystem risk finding builder.
 * Picks the first warning/error subsystem target, or falls back to health.
 */
export function linuxVersionRiskFindings(
  cross: CrossSubsystemLike | null | undefined,
  primary: SubsystemLike | null | undefined,
  {
    id,
    title,
    navTarget,
    dashboardLabel,
    versionLabel,
  }: {
    readonly id: string;
    readonly title: string;
    readonly navTarget: string;
    readonly dashboardLabel: string;
    readonly versionLabel: string;
  },
): Finding[] {
  const health = cross?.health;
  const signals = cross?.signals ?? [];

  const target: SubsystemLike | null =
    primary && (primary.status === 'error' || primary.status === 'warning')
      ? primary
      : health?.level === 'critical' || health?.level === 'warning'
        ? {
            status: health.level === 'critical' ? 'error' : 'warning',
            narrative: `${versionLabel} health score ${health.score}`,
            data: health,
            recommendations: signals
              .slice(0, 3)
              .map((s) => s.narrative)
              .filter((n): n is string => Boolean(n)),
          }
        : null;

  const skip =
    !target ||
    target.status === 'ok' ||
    target.status === 'unavailable' ||
    target.status === 'info';
  if (skip) return [];

  const score = target.data?.score ?? health?.score;
  const critical = target.status === 'error' || (score != null && score < 50);
  const level = critical ? 'critical' : 'warning';
  const recs = (target.recommendations ?? []).slice(0, 3);

  return [
    {
      id,
      severity: level,
      title,
      detail: target.narrative ?? `Aggregated ${versionLabel} posture score: ${score ?? 'unknown'}`,
      suggestedFix: {
        type: 'navigate',
        target: navTarget,
        label: recs[0] ?? dashboardLabel,
      },
    },
  ];
}
