import type { DiagnosisContext, Finding } from '../finding.js';

export function systemdResilienceRule(context: DiagnosisContext): Finding[] {
  const res = context.linuxSurface?.systemdResilience;
  if (!res) return [];
  const findings: Finding[] = [];
  for (const m of res.missed ?? []) {
    findings.push({
      id: `timer-missed-${m.unit}`,
      severity: 'info',
      category: 'systemd',
      title: `Timer may have missed run: ${m.unit}`,
      detail: `Last: ${m.last ?? 'unknown'}, Next: ${m.next ?? 'n/a'}`,
    });
  }
  const uncovered = res.watchdog?.uncovered ?? 0;
  if (uncovered >= 3) {
    findings.push({
      id: 'watchdog-coverage-low',
      severity: 'info',
      category: 'systemd',
      title: 'Long-running services lack watchdog coverage',
      detail: `${uncovered} services without WatchdogSec. Consider resilience drop-ins.`,
      metadata: { uncovered: res.watchdog?.uncoveredUnits },
    });
  }
  return findings;
}
