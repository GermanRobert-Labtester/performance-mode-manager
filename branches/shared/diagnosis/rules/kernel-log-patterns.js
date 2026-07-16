import { matchLogPatterns } from '../../monitoring/log-pattern-analyzer.js';

export function kernelLogPatternsRule(context) {
  const patterns = context.platformHealth?.logPatterns
    ?? matchLogPatterns(context.platformHealth?.i2c?.recentEvents ?? []);
  if (!patterns.length) return [];

  return patterns.slice(0, 5).map(hit => ({
    id: `log-pattern-${hit.id}`,
    severity: hit.severity === 'error' ? 'critical' : hit.severity ?? 'warning',
    category: hit.category ?? 'kernel',
    title: hit.title,
    detail: `${hit.rootCause} ${hit.recommendedFix ? `Recommended: ${hit.recommendedFix}` : ''}`.trim(),
    confidence: hit.confidence,
    sideEffects: hit.sideEffects ?? [],
    suggestedFix: hit.fixType ? {
      label: hit.recommendedFix?.slice(0, 80) ?? 'Apply suggested fix',
      type: hit.fixType,
      params: hit.fixParams ?? {},
    } : undefined,
  }));
}