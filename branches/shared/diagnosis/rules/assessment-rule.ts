import type { DiagnosisContext, Finding, FindingSeverity } from '../finding.js';

export interface AssessmentLike {
  readonly level?: string;
  readonly suggestions?: readonly string[] | null;
}

/** Shared shape for governance security assessment findings. */
export function assessmentFindingRule(
  assessment: AssessmentLike | null | undefined,
  {
    id,
    category,
    title,
  }: {
    readonly id: string;
    readonly category: string;
    readonly title: string;
  },
): Finding[] {
  if (!assessment || assessment.level === 'ok') return [];
  const severity: FindingSeverity = assessment.level === 'warning' ? 'warning' : 'info';
  return [
    {
      id,
      severity,
      category,
      title,
      detail: (assessment.suggestions ?? []).join(' '),
    },
  ];
}

export type AssessmentPath = (context: DiagnosisContext) => AssessmentLike | null | undefined;
