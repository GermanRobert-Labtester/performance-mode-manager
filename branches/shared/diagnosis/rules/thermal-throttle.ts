import type { DiagnosisContext, Finding } from '../finding.js';

export function thermalThrottleRule(context: DiagnosisContext): Finding[] {
  const throttle = context.intelligence?.cpuThermal?.throttle;
  if (!throttle?.throttling) return [];
  const detail = throttle.detail ?? 'Current frequency is below maximum while CPU load is high.';
  const finding: Finding = {
    id: 'thermal-throttle',
    severity: 'warning',
    category: 'thermal',
    title: 'CPU frequency appears thermally or power limited',
    detail,
    suggestedFix: {
      label: 'Apply context-aware governor (reduce burst heat)',
      type: 'applyContextGovernor',
      params: {},
    },
  };
  return [finding];
}
