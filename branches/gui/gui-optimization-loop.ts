// GUI optimization loop — dry-run modal, bisect flow, automation opt-in.

import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { cloneJsonRecord, isJsonObject, type JsonRecord } from '../shared/safe-json.js';
import { parseAutomationOptIn, shouldAutoApplyAutomation } from '../shared/optimization-loop/automation-opt-in.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

import {
  actionResult,
  isAutomationAutoApplyEnabled,
  parseAutomationResult,
  parseBisectPlan,
  parseOptimizationFix,
  parseOptimizationPreview,
  renderPlanSection,
  setAutomationAutoApply,
} from './gui-optimization-loop-parse.js';
import type {
  AutomationPrimary,
  ContextPatch,
  ModalHandle,
  ModalResult,
  NoticeLevel,
  OptimizationApi,
  OptimizationFix,
  OptimizationLoopOptions,
  OptimizationState,
} from './gui-optimization-loop-parse.js';
import { showBisectModalUi } from './gui-optimization-loop-bisect.js';

export {
  AUTOMATION_AUTO_APPLY_KEY,
  parseOptimizationFix,
  parseOptimizationPreview,
  parseAutomationResult,
  parseBisectPlan,
  isAutomationAutoApplyEnabled,
  setAutomationAutoApply,
} from './gui-optimization-loop-parse.js';
export type {
  OptimizationFix,
} from './gui-optimization-loop-parse.js';

export class OptimizationLoopUI {
  readonly api: OptimizationApi;
  readonly notify: (message: string, level: NoticeLevel) => void;
  readonly reload?: () => void | Promise<void>;
  readonly state: OptimizationState;

  constructor({ api, notify, reload }: OptimizationLoopOptions) {
    this.api = api;
    this.notify = notify;
    this.reload = reload;
    this.state = { measure: null, recommend: null, fix: null, bisectPlan: null };
  }

  setContext(patch: ContextPatch): void {
    if (Object.hasOwn(patch, 'measure')) this.state.measure = patch.measure;
    if (Object.hasOwn(patch, 'recommend')) this.state.recommend = patch.recommend;
    if (Object.hasOwn(patch, 'fix')) this.state.fix = parseOptimizationFix(patch.fix);
    if (Object.hasOwn(patch, 'bisectPlan')) this.state.bisectPlan = parseBisectPlan(patch.bisectPlan);
  }

  async showDryRunModal(previewValue: unknown, fixValue: unknown): Promise<ModalResult> {
    const preview = parseOptimizationPreview(previewValue);
    const fix = parseOptimizationFix(fixValue);
    if (!preview.ok || !preview.plan || !fix) {
      this.notify((preview.blocked.length ? preview.blocked : [t('optimizationPreviewBlocked')]).join('; '), 'warning');
      return { applied: false };
    }
    const { plan } = preview;
    const bodyHtml = `
      <p class="opt-plan-summary">${escapeHtml(plan.summary)}</p>
      ${plan.explanationSummary ? `<p>${escapeHtml(plan.explanationSummary)}</p>` : ''}
      ${renderPlanSection(t('optimizationPlanCommands'), plan.commands)}
      ${renderPlanSection(t('optimizationPlanServices'), plan.affectedServices)}
      ${renderPlanSection(t('optimizationPlanRollback'), plan.rollbackPlan)}
      ${plan.warnings.length
        ? `<section class="opt-plan-section opt-plan-warnings"><h4>${escapeHtml(t('optimizationPlanWarnings'))}</h4><ul>${plan.warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')}</ul></section>`
        : ''}
      <label class="opt-automation-optin">
        <input type="checkbox" data-automation-optin ${isAutomationAutoApplyEnabled() ? 'checked' : ''}>
        ${escapeHtml(t('optimizationAutomationOptIn'))}
      </label>`;

    return new Promise<ModalResult>((resolve) => {
      const { overlay, cleanup } = this.mountModal(
        t('optimizationDryRunTitle'),
        bodyHtml,
        `
          <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-opt-apply>${escapeHtml(t('optimizationApplyFromPlan'))}</button>
        `,
        () => resolve({ applied: false }),
      );
      overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', () => {
        cleanup();
        resolve({ applied: false });
      });
      overlay.querySelector('[data-opt-apply]')?.addEventListener('click', async () => {
        const optIn = overlay.querySelector<HTMLInputElement>('[data-automation-optin]')?.checked ?? false;
        setAutomationAutoApply(optIn);
        cleanup();
        const result = await this.applyFix(fix);
        resolve({ applied: true, result });
      });
    });
  }

  mountModal(
    title: string,
    bodyHtml: string,
    actionsHtml: string,
    onDismiss: () => void = () => {},
  ): ModalHandle {
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-dialog optimization-dialog" role="dialog" aria-modal="true"
           aria-labelledby="optimization-dialog-title" tabindex="-1">
        <h3 id="optimization-dialog-title">${escapeHtml(title)}</h3>
        <div class="optimization-dialog-body">${bodyHtml}</div>
        <div class="confirm-actions">${actionsHtml}</div>
      </div>`;
    const dialog = overlay.querySelector<HTMLElement>('.confirm-dialog');
    if (!dialog) throw new Error('Optimization dialog failed to mount');
    let releaseFocus = (): void => {};
    let closed = false;
    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      releaseFocus();
      overlay.remove();
    };
    const dismiss = (): void => {
      if (closed) return;
      cleanup();
      onDismiss();
    };
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) dismiss();
    });
    document.body.appendChild(overlay);
    releaseFocus = trapFocus(dialog, dismiss, opener);
    const initialFocus = dialog.querySelector<HTMLElement>('[data-opt-primary]')
      ?? dialog.querySelector<HTMLElement>('button');
    initialFocus?.focus();
    return { overlay, cleanup };
  }

  async previewFix(fixValue: unknown): Promise<ModalResult> {
    const fix = parseOptimizationFix(fixValue);
    if (!fix) {
      this.notify(t('optimizationPreviewBlocked'), 'warning');
      return { applied: false };
    }
    const result = await this.api.optimizationLoopPreview(fix);
    this.state.fix = fix;
    return this.showDryRunModal(result, fix);
  }

  private async applyFix(fix: OptimizationFix): Promise<unknown> {
    try {
      const rawResult = await this.api.optimizationLoopApply(fix);
      const result = actionResult(rawResult);
      if (result.success) {
        this.notify(t('optimizationApplied'), 'success');
        await this.reload?.();
      } else {
        this.notify(result.error ?? t('optimizationApplyFailed'), 'error');
      }
      return rawResult;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return { success: false };
    }
  }

  async handleRecommendResult(value: unknown): Promise<{ readonly autoApplied: boolean; readonly fix?: OptimizationFix }> {
    this.state.recommend = value;
    const automation = parseAutomationResult(value);
    const primaryForDecision = automation.primary
      ? { action: automation.primary.action, rule: { id: automation.primary.ruleId }, reason: automation.primary.reason }
      : null;
    const decision = shouldAutoApplyAutomation({
      autoApplyEnabled: isAutomationAutoApplyEnabled(),
      firedCount: automation.firedCount,
      primary: primaryForDecision,
    });
    const decisionFix = decision.apply ? parseOptimizationFix(decision.fix) : null;
    if (decision.apply && decisionFix) {
      const preview = parseOptimizationPreview(await this.api.optimizationLoopPreview(decisionFix));
      if (preview.ok) {
        const applied = actionResult(await this.applyFix(decisionFix));
        if (applied.success) {
          this.state.fix = decisionFix;
          this.notify(t('optimizationAutomationApplied', { reason: textValue(decision.reason) ?? '' }), 'success');
          return { autoApplied: true, fix: decisionFix };
        }
      }
    }
    if (automation.firedCount > 0 && automation.primary) {
      await this.showAutomationModal(automation.primary);
    }
    return { autoApplied: false };
  }

  showAutomationModal(primary: AutomationPrimary): Promise<ModalResult> {
    const bodyHtml = `
      <p>${escapeHtml(t('optimizationAutomationPrompt'))}</p>
      <p><strong>${escapeHtml(primary.ruleId)}</strong> — ${escapeHtml(primary.reason)}</p>
      <p><code>${escapeHtml(JSON.stringify(primary.action))}</code></p>
      <label class="opt-automation-optin">
        <input type="checkbox" data-automation-optin>
        ${escapeHtml(t('optimizationAutomationOptIn'))}
      </label>`;
    return new Promise<ModalResult>((resolve) => {
      const { overlay, cleanup } = this.mountModal(
        t('optimizationAutomationTitle'),
        bodyHtml,
        `
          <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-opt-primary>${escapeHtml(t('optimizationApplyRule'))}</button>
        `,
        () => resolve({ applied: false }),
      );
      overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', () => {
        cleanup();
        resolve({ applied: false });
      });
      overlay.querySelector('[data-opt-primary]')?.addEventListener('click', async () => {
        const optIn = overlay.querySelector<HTMLInputElement>('[data-automation-optin]')?.checked ?? false;
        setAutomationAutoApply(optIn);
        cleanup();
        this.state.fix = primary.action;
        const preview = await this.api.optimizationLoopPreview(primary.action);
        const modalResult = await this.showDryRunModal(preview, primary.action);
        resolve({ applied: modalResult.applied });
      });
    });
  }

  async showBisectModal(): Promise<void> {
    await showBisectModalUi(this);
  }
}

