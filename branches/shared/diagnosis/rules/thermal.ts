// Matches the color thresholds the TUI's formatTemp() already uses
// (branches/tui/themes.js) so "warning" here means the same temperature the
// UI already shows orange, and "critical" means the same one it shows red.
import type { DiagnosisContext, Finding } from '../finding.js';

export const THERMAL_WARNING_C = 60;
const THERMAL_CRITICAL_C = 80;

export function thermalRule(context: DiagnosisContext): Finding[] {
  const temp = context.stats?.temp ?? 0;
  if (temp <= 0) return [];

  if (temp > THERMAL_CRITICAL_C) {
    return [
      {
        id: 'thermal-critical',
        severity: 'critical',
        category: 'thermal',
        title: `CPU temperature is critically high (${temp.toFixed(1)}°C)`,
        detail:
          `Sustained temperatures above ${THERMAL_CRITICAL_C}°C risk thermal ` +
          `throttling or shutdown. Switch to a cooler profile or check case airflow.`,
      },
    ];
  }
  if (temp > THERMAL_WARNING_C) {
    return [
      {
        id: 'thermal-warning',
        severity: 'warning',
        category: 'thermal',
        title: `CPU temperature is elevated (${temp.toFixed(1)}°C)`,
        detail:
          `Temperature is above ${THERMAL_WARNING_C}°C. Worth watching if this ` +
          `persists at idle.`,
      },
    ];
  }
  return [];
}
