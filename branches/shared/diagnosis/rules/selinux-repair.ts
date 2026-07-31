import type { DiagnosisContext, Finding } from '../finding.js';

export function selinuxRepairRule(context: DiagnosisContext): Finding[] {
  const sel = context.linuxSurface?.selinux;
  if (!sel?.available || sel.health?.level === 'ok') return [];
  const topFix = sel.fixes?.[0];
  return [
    {
      id: 'selinux-repair-needed',
      severity: sel.health?.level === 'warning' ? 'warning' : 'info',
      category: 'security',
      title: 'SELinux denials detected — safe fixes available',
      detail: [
        `${sel.timeline?.total ?? 0} denials in window`,
        topFix
          ? `Recommended: ${topFix.title} (${Math.round((topFix.confidence ?? 0) * 100)}% confidence)`
          : null,
        topFix?.sideEffects?.length ? `Side effects: ${topFix.sideEffects.join('; ')}` : null,
      ]
        .filter(Boolean)
        .join('. '),
      suggestedFix:
        topFix?.type === 'restorecon' && sel.mismatches?.[0]?.path
          ? {
              label: topFix.title,
              type: 'applyRestorecon',
              params: { path: sel.mismatches[0].path },
            }
          : null,
      metadata: { fixes: sel.fixes?.slice(0, 3), mismatches: sel.mismatches?.length ?? 0 },
    },
  ];
}
