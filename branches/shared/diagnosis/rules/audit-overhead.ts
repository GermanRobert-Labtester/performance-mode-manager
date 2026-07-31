import type { DiagnosisContext, Finding } from '../finding.js';
import { assessmentFindingRule } from './assessment-rule.js';

export function auditOverheadRule(context: DiagnosisContext): Finding[] {
  return assessmentFindingRule(context.governance?.security?.audit?.assessment, {
    id: 'audit-overhead',
    category: 'security',
    title: 'auditd overhead is measurable',
  });
}
