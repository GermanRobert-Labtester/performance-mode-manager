export function auditOverheadRule(context) {
  const assessment = context.governance?.security?.audit?.assessment;
  if (!assessment || assessment.level === 'ok') return [];
  return [{
    id: 'audit-overhead',
    severity: assessment.level === 'warning' ? 'warning' : 'info',
    category: 'security',
    title: 'auditd overhead is measurable',
    detail: (assessment.suggestions ?? []).join(' '),
  }];
}