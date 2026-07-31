import type { DiagnosisContext, Finding } from '../finding.js';
import { assessmentFindingRule } from './assessment-rule.js';

export function selinuxDenialRateRule(context: DiagnosisContext): Finding[] {
  return assessmentFindingRule(context.governance?.security?.selinux?.assessment, {
    id: 'selinux-denial-rate',
    category: 'security',
    title: 'SELinux denials may be adding I/O overhead',
  });
}
