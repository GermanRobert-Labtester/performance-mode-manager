export function thermalThrottleRule(context) {
  const throttle = context.intelligence?.cpuThermal?.throttle;
  if (!throttle?.throttling) return [];
  return [{
    id: 'thermal-throttle',
    severity: 'warning',
    category: 'thermal',
    title: 'CPU frequency appears thermally or power limited',
    detail: throttle.detail ?? 'Current frequency is below maximum while CPU load is high.',
    suggestedFix: {
      label: 'Apply context-aware governor (reduce burst heat)',
      type: 'applyContextGovernor',
      params: {},
    },
  }];
}