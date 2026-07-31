// The GUI's Diagnostics panel: fetches findings from the Diagnosis layer and
// renders them with severity badges and an "Apply fix" button. Reuses the
// Services tab's existing card markup/classes (impact-indicator,
// service-item, action-btn) instead of introducing new styles, and follows
// the same per-tab module shape as gui-monitor.js / gui-processes.js.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { type FindingSeverity } from '../shared/diagnosis/finding.js';
import { textValue } from './renderer-contracts.js';

// Reuses the impact-indicator CSS classes (impact-low/medium/high) that
// already exist for the Services tab's Low/Medium/High badges.
const SEVERITY_KEYS: Readonly<Record<FindingSeverity, string>> = {
  critical: 'severityHigh',
  warning: 'severityMedium',
  info: 'severityLow'
};

interface RenderableFinding {
  readonly id: string;
  readonly severity: FindingSeverity;
  readonly title: string;
  readonly detail: string;
  readonly confidence: number | null;
  readonly sideEffects: readonly string[];
  readonly suggestedFix: { readonly label: string } | null;
}

interface DiagnosticsViewOptions {
  readonly getFindings: () => Promise<unknown>;
  readonly onApplyFix: (findingId: string) => void | Promise<void>;
}


function normalizeSeverity(value: unknown): FindingSeverity {
  return value === 'critical' || value === 'warning' ? value : 'info';
}

export class DiagnosticsView {
  readonly getFindings: () => Promise<unknown>;
  readonly onApplyFix: (findingId: string) => void | Promise<void>;
  root: HTMLElement | null;
  findings: RenderableFinding[];
  listeners: AbortController | null;
  lastFocusId: string | null;

  constructor({ getFindings, onApplyFix }: DiagnosticsViewOptions) {
    this.getFindings = getFindings;
    this.onApplyFix = onApplyFix;
    this.root = null;
    this.findings = [];
    this.listeners = null;
    this.lastFocusId = null;
  }

  private applyFixIdFromEvent(e: Event): string | null {
    const target = e.target;
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>('[data-apply-fix]')?.dataset.applyFix ?? null;
  }

  private triggerApplyFix(findingId: string): void {
    this.lastFocusId = findingId;
    void this.onApplyFix(findingId);
  }

  mount(): void {
    this.root = document.getElementById('diagnostics-content');
    if (!this.root) return;
    this.root.setAttribute('role', 'list');
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-relevant', 'additions text');
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    this.root.addEventListener('click', (e) => {
      const findingId = this.applyFixIdFromEvent(e);
      if (findingId) this.triggerApplyFix(findingId);
    }, { signal });
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const findingId = this.applyFixIdFromEvent(e);
      if (!findingId) return;
      e.preventDefault();
      this.triggerApplyFix(findingId);
    }, { signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.findings = [];
    this.lastFocusId = null;
  }

  normalizeFindings(findings: unknown): RenderableFinding[] {
    if (!Array.isArray(findings)) return [];
    return findings.flatMap((candidate) => {
      if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return [];
      const finding = candidate as Record<string, unknown>;
      const id = textValue(finding.id);
      const title = textValue(finding.title);
      if (!id || !title) return [];
      const suggested = typeof finding.suggestedFix === 'object' && finding.suggestedFix !== null
        ? finding.suggestedFix as Record<string, unknown>
        : null;
      const label = textValue(suggested?.label);
      const confidence = typeof finding.confidence === 'number' && Number.isFinite(finding.confidence)
        ? Math.min(1, Math.max(0, finding.confidence))
        : null;
      return [{
        id,
        title,
        severity: normalizeSeverity(finding.severity),
        detail: typeof finding.detail === 'string' ? finding.detail : '',
        confidence,
        sideEffects: Array.isArray(finding.sideEffects)
          ? finding.sideEffects.filter((effect): effect is string => typeof effect === 'string')
          : [],
        suggestedFix: label ? { label } : null,
      }];
    });
  }

  restoreFocus(): void {
    if (!this.root || !this.lastFocusId) return;
    const target = [...this.root.querySelectorAll<HTMLElement>('[data-apply-fix]')]
      .find(element => element.dataset.applyFix === this.lastFocusId)
      || this.root.querySelector<HTMLElement>('[data-apply-fix], .action-btn, button');
    target?.focus();
  }

  async refresh(): Promise<void> {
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
      const retryButton = this.root.querySelector<HTMLButtonElement>('[data-diagnostics-retry]');
      retryButton?.addEventListener('click', () => {
        this.refresh().catch((error: unknown) => {
          logWarn('Diagnostics retry failed:', error);
        });
      }, { once: true });
      retryButton?.focus();
      return;
    }
    this.render();
  }

  render(): void {
    if (!this.root) return;
    const findings = this.normalizeFindings(this.findings);
    if (findings.length === 0) {
      this.root.innerHTML = `
        ${emptyState(t('noIssues'), { icon: '✓' })}
        <p class="empty-state-hint">${escapeHtml(t('diagnosticsEmptyHint'))}</p>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    const parts = findings.flatMap((finding) => {
      try {
        return [renderFindingCard(finding)];
      } catch (error) {
        logWarn('Skipping malformed diagnostic finding:', error);
        return [];
      }
    });
    this.root.innerHTML = parts.join('')
      || `${emptyState(t('noIssues'), { icon: '✓' })}`;
    this.root.setAttribute('aria-busy', 'false');
    this.restoreFocus();
  }
}

function impactClassFor(severity: FindingSeverity): string {
  if (severity === 'critical') return 'high';
  if (severity === 'warning') return 'medium';
  return 'low';
}

function renderFindingCard(finding: RenderableFinding): string {
  const severityLabel = t(SEVERITY_KEYS[finding.severity]);
  const impactClass = impactClassFor(finding.severity);
  const confidence = finding.confidence !== null
    ? ` · ${Math.round(finding.confidence * 100)}% confidence`
    : '';
  const sideEffects = finding.sideEffects.length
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
  return `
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
    </div>`;
}
