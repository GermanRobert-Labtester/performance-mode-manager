import type { DiagnosisContext, Finding } from '../finding.js';

export function dnsSlowRule(context: DiagnosisContext): Finding[] {
  const dnsInfo = context.intelligence?.network?.dns;
  if (!dnsInfo?.classification?.slow) return [];
  const fastest = dnsInfo.fastest;
  const detail =
    fastest?.latencyMs != null
      ? `Fastest resolver (${fastest.label}) averaged ${fastest.latencyMs.toFixed(0)}ms for ${fastest.hostname}.`
      : 'DNS lookups are failing or timing out.';
  return [
    {
      id: 'dns-slow',
      severity: dnsInfo.classification.level === 'critical' ? 'warning' : 'info',
      category: 'network',
      title: 'DNS resolution is slow',
      detail: `${detail} Slow DNS delays every new connection and page load.`,
    },
  ];
}
