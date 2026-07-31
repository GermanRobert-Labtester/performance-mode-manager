// Typed session log export — Markdown, JSON, HTML.

import actionLog from '../audit/action-log-service.js';
import type { ActionLogEntry } from '../audit/action-log-service.js';
import { escapeHtml } from '../html-escape.js';

export interface SessionBenchmark { readonly name: string; readonly value: unknown; readonly series?: readonly number[] }
export type SessionAction = Pick<
  ActionLogEntry,
  'timestamp' | 'actionType' | 'target' | 'verificationBadge' | 'outcome'
>;
export interface SessionData {
  readonly exportedAt: string;
  readonly actions: readonly SessionAction[];
  readonly panelsViewed?: readonly string[];
  readonly benchmarks: readonly SessionBenchmark[];
  readonly issueCount: number;
}

function toSessionAction(entry: ActionLogEntry): SessionAction {
  // Explicit field selection — Pick<> is compile-time only and would otherwise
  // leak metadata, preSnapshot, executeResult into exports.
  return {
    timestamp: entry.timestamp,
    actionType: entry.actionType,
    target: entry.target,
    verificationBadge: entry.verificationBadge,
    outcome: entry.outcome,
  };
}

export async function collectSessionData({ since, panels = [], benchmarks = [] }: {
  readonly since?: number;
  readonly panels?: readonly string[];
  readonly benchmarks?: readonly SessionBenchmark[];
} = {}): Promise<SessionData> {
  const actions = (await actionLog.list({ limit: 500, since })).map(toSessionAction);
  return {
    exportedAt: new Date().toISOString(),
    actions,
    panelsViewed: panels,
    benchmarks,
    issueCount: actions.filter(a => a.outcome === 'failure' || a.verificationBadge === 'unverified').length,
  };
}

export function exportSessionMarkdown(data: SessionData): string {
  const lines = [
    `# Performance Mode Manager — Session Report`,
    ``,
    `Exported: ${data.exportedAt}`,
    ``,
    `## Summary`,
    `- Actions logged: ${data.actions.length}`,
    `- Issues detected: ${data.issueCount}`,
    ``,
    `## Actions`,
  ];
  for (const a of data.actions) {
    lines.push(`- **${a.actionType}** → ${a.target} [${a.verificationBadge}] (${a.outcome})`);
  }
  if (data.benchmarks?.length) {
    lines.push('', '## Benchmarks', '');
    for (const b of data.benchmarks) lines.push(`- ${b.name}: ${b.value}`);
  }
  return lines.join('\n');
}

export function exportSessionJson(data: SessionData): string {
  return JSON.stringify(data, null, 2);
}

export function exportSessionHtml(data: SessionData): string {
  const spark = (values: readonly number[] = []) => {
    const chars = '▁▂▃▄▅▆▇█';
    const max = Math.max(...values, 1);
    return values.map(v => chars[Math.min(chars.length - 1, Math.floor((v / max) * (chars.length - 1)))]).join('');
  };
  const benchSpark = data.benchmarks?.[0]?.series ? spark(data.benchmarks[0].series) : '▃▅▇▅▃';

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>PMM Session Report</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.4rem .6rem}
.badge{font-size:.85em}.spark{font-family:monospace;font-size:1.4rem;letter-spacing:1px}</style></head>
<body><h1>Session Report</h1><p>Exported ${escapeHtml(data.exportedAt)}</p>
<h2>Summary</h2><ul><li>Actions: ${data.actions.length}</li><li>Issues: ${data.issueCount}</li></ul>
<div class="spark" aria-label="benchmark sparkline">${benchSpark}</div>
<h2>Actions</h2><table><tr><th>Time</th><th>Action</th><th>Target</th><th>Badge</th><th>Outcome</th></tr>
${data.actions.map(a => `<tr><td>${new Date(a.timestamp).toISOString()}</td><td>${escapeHtml(a.actionType)}</td>
<td>${escapeHtml(a.target)}</td><td class="badge">${escapeHtml(a.verificationBadge)}</td><td>${escapeHtml(a.outcome)}</td></tr>`).join('')}
</table></body></html>`;
}

export async function exportSession(
  format: 'markdown' | 'json' | 'html' = 'markdown',
  options: Parameters<typeof collectSessionData>[0] = {},
) {
  const data = await collectSessionData(options);
  if (format === 'json') return { format, content: exportSessionJson(data), data };
  if (format === 'html') return { format, content: exportSessionHtml(data), data };
  return { format: 'markdown', content: exportSessionMarkdown(data), data };
}

export default { exportSession, collectSessionData };
