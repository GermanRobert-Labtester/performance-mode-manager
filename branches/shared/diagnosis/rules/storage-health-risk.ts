import type { DiagnosisContext, Finding } from '../finding.js';

export function storageHealthRiskRule(context: Pick<DiagnosisContext, 'linuxSurface'>): Finding[] {
  const risk = context.linuxSurface?.storageHealth?.risk;
  const mdadm = context.linuxSurface?.storageHealth?.mdadm;
  const findings: Finding[] = [];
  if (mdadm?.degraded) {
    findings.push({
      id: 'mdadm-degraded',
      severity: 'critical',
      category: 'storage',
      title: 'RAID array is degraded',
      detail: `State: ${mdadm.state}. Failed devices: ${mdadm.failedDevices ?? 'unknown'}`,
    });
  }
  if (risk && risk.level === 'critical') {
    findings.push({
      id: 'storage-health-critical',
      severity: 'critical',
      category: 'storage',
      title: 'Storage health risk score is critical',
      detail: (risk.factors ?? []).join('; ') || `Risk score: ${risk.score}`,
    });
  } else if (risk && risk.level === 'warning') {
    findings.push({
      id: 'storage-health-warning',
      severity: 'warning',
      category: 'storage',
      title: 'Storage health needs attention',
      detail: (risk.factors ?? []).join('; ') || `Risk score: ${risk.score}`,
    });
  }
  return findings;
}
