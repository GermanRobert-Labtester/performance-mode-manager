import { formatPercent } from '../shared/format.js';

const SPARK_GLYPHS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
const METRIC_LABELS = { cpu: 'CPU', ram: 'RAM', gpu: 'GPU', temp: 'Temp' };
const SEVERITY_LABELS = { critical: 'CRIT', error: 'ERR', warning: 'WARN', info: 'INFO' };

function sparkGlyph(value, max) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return SPARK_GLYPHS[0];
  const ratio = Math.min(1, Math.max(0, value / max));
  const index = Math.min(SPARK_GLYPHS.length - 1, Math.floor(ratio * SPARK_GLYPHS.length));
  return SPARK_GLYPHS[index];
}

export function renderSparkline(points, { max = 100, width = 40 } = {}) {
  if (!Array.isArray(points) || points.length === 0) return '·'.repeat(width);
  const slice = points.slice(-width);
  const glyphs = slice.map(point => sparkGlyph(point.value, max)).join('');
  return glyphs.length < width ? '·'.repeat(width - glyphs.length) + glyphs : glyphs;
}

export function renderMetricRow(metricKey, points, { theme = {}, width = 40 } = {}) {
  const label = METRIC_LABELS[metricKey] ?? metricKey.toUpperCase();
  const latest = points.length ? points[points.length - 1].value : 0;
  const max = metricKey === 'temp' ? 120 : 100;
  const line = renderSparkline(points, { max, width });
  const { dim = '', reset = '', accent = '' } = theme;
  const value = metricKey === 'temp' ? `${latest.toFixed(0)}°C` : formatPercent(latest, 0);
  return `${dim}${label.padEnd(5)}${reset} ${accent}${line}${reset} ${value.padStart(6)}`;
}

export function renderCorrelatedList(correlatedSpikes, { theme = {} } = {}) {
  const { dim = '', reset = '', warning = '', danger = '' } = theme;
  const withEvents = (correlatedSpikes ?? []).filter(spike => spike.relatedEvents?.length > 0);
  if (withEvents.length === 0) {
    return [`${dim}No spikes correlated with kernel events in this window.${reset}`];
  }
  const lines = [];
  for (const spike of withEvents) {
    const time = new Date(spike.timestamp).toLocaleTimeString();
    const hasSevere = spike.relatedEvents.some(e => e.severity === 'critical' || e.severity === 'error');
    const color = hasSevere ? danger : warning;
    lines.push(`${color}${time} — ${spike.metric.toUpperCase()} → ${spike.value.toFixed(0)}${reset}`);
    for (const event of spike.relatedEvents) {
      const severityLabel = SEVERITY_LABELS[event.severity] ?? 'INFO';
      lines.push(`    ${dim}[${severityLabel}] ${event.subsystemLabel}: ${event.message}${reset}`);
    }
  }
  return lines;
}

export function renderAvailabilityNotice(availability) {
  if (availability?.available) return null;
  if (availability?.reason === 'permission-denied') {
    return 'Kernel log access unavailable: insufficient permissions for journalctl/dmesg.';
  }
  if (availability?.reason === 'no-systemd') {
    return 'Kernel log access unavailable: journalctl not found and dmesg failed.';
  }
  return 'Kernel log access unavailable.';
}