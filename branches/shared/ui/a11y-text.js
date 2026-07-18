// Environment-neutral accessibility text helpers shared by both frontends.
// Lives in shared/ (not gui/) so backend intelligence modules can build
// screen-reader text without importing renderer code — the GUI re-exports
// this from gui/a11y.js for its DOM-focused consumers.

/**
 * Text alternative for sparkline/bar charts (screen readers).
 */
export function chartAccessibleSummary({
  label,
  value,
  unit = '',
  trend = 'stable',
  threshold = null,
} = {}) {
  const valueText = value == null ? 'unknown' : `${value}${unit}`;
  const thresholdText = threshold == null ? '' : `, threshold: ${threshold}${unit}`;
  return `${label}: ${valueText}, trend: ${trend}${thresholdText}`;
}
