import { matchLogPatterns } from '../../monitoring/log-pattern-analyzer.js';
import type { DiagnosisContext, Finding, FindingSeverity } from '../finding.js';

export function kernelLogPatternsRule(
  context: Pick<DiagnosisContext, 'platformHealth'>,
): Finding[] {
  const patterns =
    context.platformHealth?.logPatterns ??
    matchLogPatterns(context.platformHealth?.i2c?.recentEvents ?? []);
  if (!patterns.length) return [];

  return patterns.slice(0, 5).map((hit) => {
    const severity: FindingSeverity =
      hit.severity === 'error'
        ? 'critical'
        : hit.severity === 'critical' || hit.severity === 'info'
          ? hit.severity
          : 'warning';
    return {
      id: `log-pattern-${hit.id}`,
      severity,
      category: hit.category ?? 'kernel',
      title: hit.title,
      detail:
        `${hit.rootCause} ${hit.recommendedFix ? `Recommended: ${hit.recommendedFix}` : ''}`.trim(),
      confidence: hit.confidence,
      sideEffects: hit.sideEffects ?? [],
      suggestedFix: hit.fixType
        ? {
            label: hit.recommendedFix?.slice(0, 80) ?? 'Apply suggested fix',
            type: hit.fixType,
            params: hit.fixParams ?? {},
          }
        : undefined,
    };
  });
}
