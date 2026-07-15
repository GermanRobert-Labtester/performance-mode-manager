export function selinuxDenialRateRule(context) {
  const assessment = context.governance?.security?.selinux?.assessment;
  if (!assessment || assessment.level === 'ok') return [];
  return [{
    id: 'selinux-denial-rate',
    severity: assessment.level === 'warning' ? 'warning' : 'info',
    category: 'security',
    title: 'SELinux denials may be adding I/O overhead',
    detail: (assessment.suggestions ?? []).join(' '),
  }];
}