// Diagnosis fix, undo/redo, comparison, session export for EnhancedGUI.
import { escapeHtml } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, parseActionResult, textValue } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';
import type { ComparisonReport } from '../shared/reporting/comparison-service.js';
import type { NotificationOptions, NotificationType } from './notifications.js';

export type RendererActionsHost = {
  api: RendererApi;
  diagnostics: { refresh(): Promise<unknown> };
  showNotification(message: string, type?: NotificationType, options?: NotificationOptions): number;
  reloadData(): Promise<unknown>;
  loadActiveProfile(): Promise<unknown>;
};

export async function applyDiagnosisFix(host: RendererActionsHost, findingId: string): Promise<void> {
  try {
    const result = parseActionResult(await host.api.applyDiagnosisFix(findingId));
    host.showNotification(
      result.success ? t('fixApplied') : t('failed', { error: result.error }),
      result.success ? 'success' : 'error',
    );
    const refreshResults = await Promise.allSettled([
      host.diagnostics.refresh(),
      host.reloadData(),
      host.loadActiveProfile(),
    ]);
    for (const settled of refreshResults) {
      if (settled.status === 'rejected') {
        logWarn('Post-fix refresh failed:', settled.reason);
      }
    }
  } catch (error) {
    host.showNotification(t('fixFailed', { error: sanitizeErrorMessage(error) }), 'error');
  }
}

export function renderComparison(report: ComparisonReport | null): void {
  const hostEl = document.getElementById('modes');
  if (!hostEl || !report) return;
  let panel = document.getElementById('comparison-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'comparison-panel';
    panel.className = 'comparison-panel';
    hostEl.appendChild(panel);
  }
  panel.innerHTML = `
      <h3>${escapeHtml(t('comparisonTitle'))}</h3>
      <p class="change-point">${escapeHtml(report.summary)}</p>
      <ul>${report.rows.map(row => `<li>${escapeHtml(row.line)}</li>`).join('')}</ul>`;
}

export async function undoLastAction(host: RendererActionsHost): Promise<void> {
  try {
    const result = asRecord(await host.api.undoLastAction());
    if (result?.success === true) {
      host.showNotification(`Reverted ${textValue(result.entry, 500) ?? 'last action'}`, 'success');
      await host.reloadData();
      return;
    }
    host.showNotification(textValue(result?.error, 2000) ?? 'Nothing to undo', 'info');
  } catch (error) {
    host.showNotification(sanitizeErrorMessage(error), 'error');
  }
}

export async function redoLastAction(host: RendererActionsHost): Promise<void> {
  try {
    const result = asRecord(await host.api.redoLastAction());
    if (result?.success === true) {
      host.showNotification(`Re-applied ${textValue(result.entry, 500) ?? 'last action'}`, 'success');
      await host.reloadData();
      return;
    }
    host.showNotification(
      textValue(result?.error, 2000) ?? 'Nothing to redo',
      result?.drifted === true ? 'warning' : 'info',
    );
  } catch (error) {
    host.showNotification(sanitizeErrorMessage(error), 'error');
  }
}

export async function exportSessionReport(host: RendererActionsHost): Promise<void> {
  try {
    const result = asRecord(await host.api.exportSession('markdown'));
    if (result?.success !== true) {
      host.showNotification(textValue(result?.error, 2000) ?? 'Session export failed', 'error');
      return;
    }
    const content = typeof result.content === 'string' ? result.content.slice(0, 10_000_000) : '';
    const format = result.format === 'json' || result.format === 'html' || result.format === 'markdown'
      ? result.format
      : 'markdown';
    const blob = new Blob([content], { type: format === 'html' ? 'text/html' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pmm-session-${Date.now()}.${format === 'json' ? 'json' : format === 'html' ? 'html' : 'md'}`;
    a.click();
    URL.revokeObjectURL(url);
    host.showNotification('Session report downloaded', 'success');
  } catch (error) {
    host.showNotification(sanitizeErrorMessage(error), 'error');
  }
}
