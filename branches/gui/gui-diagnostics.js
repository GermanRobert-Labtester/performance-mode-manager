// The GUI's Diagnostics panel: fetches findings from the Diagnosis layer and
// renders them with severity badges and an "Apply fix" button. Reuses the
// Services tab's existing card markup/classes (impact-indicator,
// service-item, action-btn) instead of introducing new styles, and follows
// the same per-tab module shape as gui-monitor.js / gui-processes.js.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

// Reuses the impact-indicator CSS classes (impact-low/medium/high) that
// already exist for the Services tab's Low/Medium/High badges.
const SEVERITY_KEYS = {
  critical: 'severityHigh',
  warning: 'severityMedium',
  info: 'severityLow'
};

export class DiagnosticsView {
  constructor({ getFindings, onApplyFix }) {
    this.getFindings = getFindings;
    this.onApplyFix = onApplyFix;
    this.root = null;
    this.findings = [];
    this.listeners = null;
    this.lastFocusId = null;
  }

  mount() {
    this.root = document.getElementById('diagnostics-content');
    if (!this.root) return;
    this.root.setAttribute('role', 'list');
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-relevant', 'additions text');
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apply-fix]');
      if (!btn) return;
      this.lastFocusId = btn.dataset.applyFix;
      this.onApplyFix(btn.dataset.applyFix);
    }, { signal: this.listeners.signal });
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const btn = e.target.closest('[data-apply-fix]');
      if (!btn) return;
      e.preventDefault();
      this.lastFocusId = btn.dataset.applyFix;
      this.onApplyFix(btn.dataset.applyFix);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.findings = [];
    this.lastFocusId = null;
  }

  normalizeFindings(findings) {
    if (!Array.isArray(findings)) return [];
    return findings.filter(finding =>
      finding
      && typeof finding === 'object'
      && typeof finding.id === 'string'
      && typeof finding.title === 'string'
    );
  }

  restoreFocus() {
    if (!this.root || !this.lastFocusId) return;
    const safeId = String(this.lastFocusId).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const target = this.root.querySelector(`[data-apply-fix="${safeId}"]`)
      || this.root.querySelector('[data-apply-fix], .action-btn, button');
    target?.focus?.();
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('checkingSystem'), { skeleton: true });
    try {
      this.findings = this.normalizeFindings(await this.getFindings());
    } catch (e) {
      logWarn('Diagnostics fetch failed:', e);
      this.root.innerHTML = `
        ${loadingState(t('diagnosticsFailed'), { error: true })}
        <p class="empty-state-message">${escapeHtml(t('diagnosticsFailedHint'))}</p>
        <button type="button" class="action-btn" data-diagnostics-retry>${escapeHtml(t('retryDiagnostics'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      this.root.querySelector('[data-diagnostics-retry]')?.addEventListener('click', () => {
        this.refresh().catch(() => {});
      }, { once: true });
      this.root.querySelector('[data-diagnostics-retry]')?.focus();
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    const findings = this.normalizeFindings(this.findings);
    if (findings.length === 0) {
      this.root.innerHTML = `
        ${emptyState(t('noIssues'), { icon: '✓' })}
        <p class="empty-state-hint">${escapeHtml(t('diagnosticsEmptyHint'))}</p>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    const parts = [];
    for (const finding of findings) {
      try {
        const severityKey = SEVERITY_KEYS[finding.severity] || 'severityLow';
        const severityLabel = t(severityKey);
        const impactClass = finding.severity === 'critical'
          ? 'high'
          : finding.severity === 'warning' ? 'medium' : 'low';
        const confidence = Number.isFinite(finding.confidence)
          ? ` · ${Math.round(finding.confidence * 100)}% confidence`
          : '';
        const sideEffects = Array.isArray(finding.sideEffects) && finding.sideEffects.length
          ? `<span class="item-description">${escapeHtml(`Side effects: ${finding.sideEffects.join('; ')}`)}</span>`
          : '';
        const fixButton = finding.suggestedFix?.label
          ? `<div class="service-item-actions">
               <button type="button" class="action-btn" data-apply-fix="${escapeHtml(finding.id)}"
                       aria-label="${escapeHtml(finding.suggestedFix.label)}: ${escapeHtml(finding.title)}">
                 ${escapeHtml(finding.suggestedFix.label)}
               </button>
             </div>`
          : '';
        parts.push(`
        <div class="service-item${finding.severity === 'critical' ? ' service-item-caution' : ''}" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">
                ${escapeHtml(finding.title)}
                <span class="impact-indicator impact-${impactClass}">${escapeHtml(severityLabel)}</span>
              </span>
              <span class="item-description">${escapeHtml(finding.detail ?? '')}${escapeHtml(confidence)}</span>
              ${sideEffects}
            </div>
            ${fixButton}
          </div>
        </div>`);
      } catch (error) {
        logWarn('Skipping malformed diagnostic finding:', error);
      }
    }
    this.root.innerHTML = parts.join('')
      || `${emptyState(t('noIssues'), { icon: '✓' })}`;
    this.root.setAttribute('aria-busy', 'false');
    this.restoreFocus();
  }
}
