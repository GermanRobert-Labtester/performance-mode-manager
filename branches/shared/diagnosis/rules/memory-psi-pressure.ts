import type { DiagnosisContext, Finding } from '../finding.js';

export function memoryPsiPressureRule(context: DiagnosisContext): Finding[] {
  const pressure = context.intelligence?.memory?.pressure;
  if (!pressure || pressure.level === 'ok' || pressure.level === 'unknown') return [];

  const severity = pressure.level === 'critical' ? 'critical' : 'warning';
  const detail = [
    pressure.some10 != null ? `PSI some avg10=${pressure.some10.toFixed(1)}` : null,
    pressure.full10 != null ? `PSI full avg10=${pressure.full10.toFixed(1)}` : null,
    ...(pressure.suggestions ?? []),
  ]
    .filter(Boolean)
    .join(' — ');

  const finding: Finding = {
    id: 'memory-psi-pressure',
    severity,
    category: 'memory',
    title: 'Memory pressure building (PSI)',
    detail,
  };

  if (pressure.level === 'critical') {
    finding.suggestedFix = {
      label: 'Clear system page caches',
      type: 'applySetting',
      params: { key: 'clearSystemCaches', value: true },
    };
  }
  return [finding];
}
