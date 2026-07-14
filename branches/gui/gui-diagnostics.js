// The GUI's Diagnostics panel: fetches findings from the Diagnosis layer and
// renders them with severity badges and an "Apply fix" button. Reuses the
// Services tab's existing card markup/classes (impact-indicator,
// service-item, action-btn) instead of introducing new styles, and follows
// the same per-tab module shape as gui-monitor.js / gui-processes.js.
import { escapeHtml } from './gui-dom.js';

// Reuses the impact-indicator CSS classes (impact-low/medium/high) that
// already exist for the Services tab's Low/Medium/High badges.
const SEVERITY_LABELS = { critical: 'High', warning: 'Medium', info: 'Low' };

export class DiagnosticsView {
  constructor({ getFindings, onApplyFix }) {
    this.getFindings = getFindings;
    this.onApplyFix = onApplyFix;
    this.root = null;
    this.findings = [];
  }

  mount() {
    this.root = document.getElementById('diagnostics-content');
    if (!this.root) return;
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apply-fix]');
      if (!btn) return;
      this.onApplyFix(btn.dataset.applyFix);
    });
  }

  async refresh() {
    if (!this.root) return;
    this.root.innerHTML = '<div class="loading">Checking system…</div>';
    try {
      this.findings = await this.getFindings();
    } catch (e) {
      this.root.innerHTML = '<div class="loading">Failed to run diagnostics.</div>';
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    if (this.findings.length === 0) {
      this.root.innerHTML = '<p class="custom-empty">No issues detected.</p>';
      return;
    }
    this.root.innerHTML = this.findings.map(finding => {
      const severityLabel = SEVERITY_LABELS[finding.severity] || finding.severity;
      const fixButton = finding.suggestedFix
        ? `<div class="service-item-actions">
             <button type="button" class="action-btn" data-apply-fix="${escapeHtml(finding.id)}">${escapeHtml(finding.suggestedFix.label)}</button>
           </div>`
        : '';
      return `
        <div class="service-item${finding.severity === 'critical' ? ' service-item-caution' : ''}">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">
                ${escapeHtml(finding.title)}
                <span class="impact-indicator impact-${severityLabel.toLowerCase()}">${escapeHtml(severityLabel)}</span>
              </span>
              <span class="item-description">${escapeHtml(finding.detail)}</span>
            </div>
            ${fixButton}
          </div>
        </div>
      `;
    }).join('');
  }
}
