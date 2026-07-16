export function systemdResilienceRule(context) {
  const res = context.linuxSurface?.systemdResilience;
  if (!res) return [];
  const findings = [];
  for (const m of res.missed ?? []) {
    findings.push({
      id: `timer-missed-${m.unit}`,
      severity: 'info',
      category: 'systemd',
      title: `Timer may have missed run: ${m.unit}`,
      detail: `Last: ${m.last ?? 'unknown'}, Next: ${m.next ?? 'n/a'}`,
    });
  }
  if ((res.watchdog?.uncovered ?? 0) >= 3) {
    findings.push({
      id: 'watchdog-coverage-low',
      severity: 'info',
      category: 'systemd',
      title: 'Long-running services lack watchdog coverage',
      detail: `${res.watchdog.uncovered} services without WatchdogSec. Consider resilience drop-ins.`,
      metadata: { uncovered: res.watchdog.uncoveredUnits },
    });
  }
  return findings;
}