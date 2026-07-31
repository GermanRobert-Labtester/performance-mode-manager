// Shared semantic severity labels for TUI/GUI status rendering.

export type SemanticSeverity = 'healthy' | 'warning' | 'critical' | 'info' | 'suggestion';

export function severityLevel(
  value: unknown,
  { warn = 70, crit = 90 }: { warn?: number; crit?: number } = {},
): Exclude<SemanticSeverity, 'suggestion'> {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'info';
  if (value >= crit) return 'critical';
  if (value >= warn) return 'warning';
  return 'healthy';
}

type SeverityMeta = { label: string; prefix: string; guiClass: string };

const SEVERITY_ROWS: ReadonlyArray<readonly [SemanticSeverity, SeverityMeta]> = [
  ['healthy', { label: 'OK', prefix: '[OK]', guiClass: 'severity-healthy' }],
  ['warning', { label: 'WARN', prefix: '[WARN]', guiClass: 'severity-warning' }],
  ['critical', { label: 'CRIT', prefix: '[CRIT]', guiClass: 'severity-critical' }],
  ['info', { label: 'INFO', prefix: '[i]', guiClass: 'severity-info' }],
  ['suggestion', { label: 'TIP', prefix: '[→]', guiClass: 'severity-suggestion' }],
];

export const SEMANTIC_SEVERITY: Readonly<Record<SemanticSeverity, SeverityMeta>> = Object.freeze(
  Object.fromEntries(SEVERITY_ROWS) as Record<SemanticSeverity, SeverityMeta>,
);
