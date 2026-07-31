import type { DiagnosisContext, Finding } from '../finding.js';

export function firmwareReadinessRule(context: DiagnosisContext): Finding[] {
  const fw = context.linuxSurface?.firmwareReadiness?.readiness;
  if (!fw || fw.ready) return [];
  return [
    {
      id: 'firmware-not-ready',
      severity: 'warning',
      category: 'firmware',
      title: 'Firmware update pre-flight checks failed',
      detail: (fw.blockers ?? []).concat(fw.warnings ?? []).join('; '),
    },
  ];
}
