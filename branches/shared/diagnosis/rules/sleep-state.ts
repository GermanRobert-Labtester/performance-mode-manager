import type { DiagnosisContext, Finding } from '../finding.js';

export function sleepStateRule(context: Pick<DiagnosisContext, 'linuxSurface'>): Finding[] {
  const validation = context.linuxSurface?.sleep?.validation;
  if (!validation || validation.level === 'ok') return [];
  const findings: Finding[] = [];
  if (validation.issues?.length) {
    findings.push({
      id: 'sleep-hibernate-broken',
      severity: 'warning',
      category: 'power',
      title: 'Hibernate/suspend configuration has issues',
      detail: validation.issues.join('; '),
      suggestedFix: validation.issues.some((i) => /swap/i.test(i))
        ? {
            type: 'info',
            params: { hint: 'Increase swap to at least RAM size or disable hibernate' },
          }
        : null,
    });
  }
  for (const w of validation.warnings ?? []) {
    findings.push({
      id: 'sleep-config-warning',
      severity: 'info',
      category: 'power',
      title: 'Sleep configuration warning',
      detail: w,
    });
  }
  return findings;
}
