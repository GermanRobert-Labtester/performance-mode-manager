import type { DiagnosisContext, Finding } from '../finding.js';

export function networkSysctlSuboptimalRule(context: DiagnosisContext): Finding[] {
  const recs = context.intelligence?.network?.sysctlRecommendations;
  if (!Array.isArray(recs) || recs.length === 0) return [];
  const detail = recs
    .slice(0, 4)
    .map((row) => `${row.key}: ${row.current ?? 'unset'} → ${row.value}`)
    .join('; ');
  return [
    {
      id: 'network-sysctl-suboptimal',
      severity: 'info',
      category: 'network',
      title: 'Network sysctl tuning can be improved',
      detail,
      suggestedFix: {
        label: 'Apply recommended network sysctl values (runtime)',
        type: 'applyNetworkSysctl',
        params: { entries: recs.map((row) => ({ key: row.key, value: String(row.value) })) },
      },
    },
  ];
}
