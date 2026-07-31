import type { DiagnosisContext, Finding } from '../finding.js';

export function hiddenTaxProcessesRule(context: DiagnosisContext): Finding[] {
  const hidden = context.governance?.processes?.hiddenTax;
  if (!Array.isArray(hidden) || hidden.length === 0) return [];
  const top = hidden[0];
  return [
    {
      id: 'hidden-tax-processes',
      severity: 'info',
      category: 'process',
      title: 'Hidden tax processes detected',
      detail: `${top.name} (pid ${top.pid}) scores ${top.impactScore?.toFixed?.(1)} impact with only ${top.cpu?.toFixed?.(1)}% CPU — likely kernel/interrupt overhead.`,
    },
  ];
}
