// GUI optimization loop — dry-run modal, bisect flow, automation opt-in.

import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';
import { storageGet, storageSet } from './storage.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { parseAutomationOptIn, shouldAutoApplyAutomation } from '../shared/optimization-loop/automation-opt-in.js';

export const AUTOMATION_AUTO_APPLY_KEY = 'optimizationAutomationAutoApply';

export function isAutomationAutoApplyEnabled() {
  return parseAutomationOptIn(storageGet(AUTOMATION_AUTO_APPLY_KEY, 'false'));
}

export function setAutomationAutoApply(enabled) {
  storageSet(AUTOMATION_AUTO_APPLY_KEY, enabled ? 'true' : 'false');
}

function renderPlanSection(title, items, { empty = '(none)' } = {}) {
  if (!items?.length) {
    return `<section class="opt-plan-section"><h4>${escapeHtml(title)}</h4><p class="opt-plan-empty">${escapeHtml(empty)}</p></section>`;
  }
  const list = items.map(item => {
    if (typeof item === 'string') return `<li><code>${escapeHtml(item)}</code></li>`;
    const cmd = item.command ?? item.action ?? item.unit ?? JSON.stringify(item);
    const kind = item.kind ? `<span class="opt-plan-kind">${escapeHtml(item.kind)}</span> ` : '';
    return `<li>${kind}<code>${escapeHtml(String(cmd))}</code></li>`;
  }).join('');
  return `<section class="opt-plan-section"><h4>${escapeHtml(title)}</h4><ul class="opt-plan-list">${list}</ul></section>`;
}

export class OptimizationLoopUI {
  constructor({ api, notify, reload }) {
    this.api = api;
    this.notify = notify;
    this.reload = reload;
    this.state = {
      measure: null,
      recommend: null,
      fix: null,
      bisectPlan: null,
    };
  }

  setContext(patch) {
    Object.assign(this.state, patch);
  }

  async showDryRunModal(previewResult, fix) {
    if (!previewResult?.ok) {
      this.notify((previewResult?.blocked ?? [t('optimizationPreviewBlocked')]).join('; '), 'warning');
      return { applied: false };
    }
    const plan = previewResult.plan ?? {};
    const explanation = plan.explanation ?? {};
    const bodyHtml = `
      <p class="opt-plan-summary">${escapeHtml(plan.summary ?? '')}</p>
      ${explanation.summary ? `<p>${escapeHtml(explanation.summary)}</p>` : ''}
      ${renderPlanSection(t('optimizationPlanCommands'), plan.commands)}
      ${renderPlanSection(t('optimizationPlanServices'), plan.affectedServices)}
      ${renderPlanSection(t('optimizationPlanRollback'), (plan.rollbackPlan ?? []).map(r => r.note ?? `${r.action} ${r.target ?? ''}`.trim()))}
      ${(explanation.warnings ?? []).length
    ? `<section class="opt-plan-section opt-plan-warnings"><h4>${escapeHtml(t('optimizationPlanWarnings'))}</h4><ul>${explanation.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul></section>`
    : ''}
      <label class="opt-automation-optin">
        <input type="checkbox" data-automation-optin ${isAutomationAutoApplyEnabled() ? 'checked' : ''}>
        ${escapeHtml(t('optimizationAutomationOptIn'))}
      </label>`;

    return new Promise(resolve => {
      const { overlay, cleanup } = this._mountModal(
        t('optimizationDryRunTitle'),
        bodyHtml,
        `
          <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-opt-apply>${escapeHtml(t('optimizationApplyFromPlan'))}</button>
        `,
      );
      overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', () => {
        cleanup({ applied: false });
        resolve({ applied: false });
      });
      overlay.querySelector('[data-opt-apply]')?.addEventListener('click', async () => {
        const optIn = overlay.querySelector('[data-automation-optin]')?.checked ?? false;
        setAutomationAutoApply(optIn);
        cleanup({ applied: true });
        const result = await this._applyFix(fix);
        resolve({ applied: true, result });
      });
    });
  }

  _mountModal(title, bodyHtml, actionsHtml) {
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
    let releaseFocus = () => {};
    const cleanup = (result) => {
      releaseFocus();
      overlay.remove();
      return result;
    };
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup({ cancelled: true });
    });
    document.body.appendChild(overlay);
    const dialog = overlay.querySelector('.confirm-dialog');
    releaseFocus = trapFocus(dialog, () => cleanup({ cancelled: true }), opener);
    dialog.querySelector('[data-opt-primary]')?.focus()
      ?? dialog.querySelector('button')?.focus();
    return { overlay, cleanup };
  }

  async previewFix(fix) {
    const result = await this.api.optimizationLoopPreview(fix);
    this.state.fix = fix;
    return this.showDryRunModal(result, fix);
  }

  async _applyFix(fix) {
    try {
      const result = await this.api.optimizationLoopApply(fix);
      if (result?.success) {
        this.notify(t('optimizationApplied'), 'success');
        await this.reload?.();
      } else {
        this.notify(result?.error ?? t('optimizationApplyFailed'), 'error');
      }
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return { success: false };
    }
  }

  async handleRecommendResult(result) {
    this.state.recommend = result;
    const automation = result?.automation;
    const decision = shouldAutoApplyAutomation({
      autoApplyEnabled: isAutomationAutoApplyEnabled(),
      firedCount: automation?.fired?.length ?? 0,
      primary: automation?.primary ?? null,
    });
    if (decision.apply) {
      const preview = await this.api.optimizationLoopPreview(decision.fix);
      if (preview?.ok) {
        const applied = await this._applyFix(decision.fix);
        this.state.fix = decision.fix;
        this.notify(t('optimizationAutomationApplied', { reason: decision.reason ?? '' }), 'success');
        return { autoApplied: Boolean(applied?.success), fix: decision.fix };
      }
    }
    if ((automation?.fired?.length ?? 0) > 0) {
      await this.showAutomationModal(automation.primary);
    }
    return { autoApplied: false };
  }

  showAutomationModal(primary) {
    if (!primary?.action) return Promise.resolve({ applied: false });
    const bodyHtml = `
      <p>${escapeHtml(t('optimizationAutomationPrompt'))}</p>
      <p><strong>${escapeHtml(primary.rule?.id ?? 'rule')}</strong> — ${escapeHtml(primary.reason ?? '')}</p>
      <p><code>${escapeHtml(JSON.stringify(primary.action))}</code></p>
      <label class="opt-automation-optin">
        <input type="checkbox" data-automation-optin>
        ${escapeHtml(t('optimizationAutomationOptIn'))}
      </label>`;
    return new Promise(resolve => {
      const { overlay, cleanup } = this._mountModal(
        t('optimizationAutomationTitle'),
        bodyHtml,
        `
          <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-opt-primary>${escapeHtml(t('optimizationApplyRule'))}</button>
        `,
      );
      overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', () => {
        cleanup({});
        resolve({ applied: false });
      });
      overlay.querySelector('[data-opt-primary]')?.addEventListener('click', async () => {
        const optIn = overlay.querySelector('[data-automation-optin]')?.checked ?? false;
        setAutomationAutoApply(optIn);
        cleanup({});
        const fix = primary.action;
        this.state.fix = fix;
        const preview = await this.api.optimizationLoopPreview(fix);
        const modalResult = await this.showDryRunModal(preview, fix);
        resolve({ applied: Boolean(modalResult?.applied) });
      });
    });
  }

  async showBisectModal() {
    const defaultBad = Date.now();
    const defaultGood = defaultBad - 24 * 60 * 60 * 1000;
    const bodyHtml = `
      <p>${escapeHtml(t('optimizationBisectHint'))}</p>
      <div class="opt-bisect-fields">
        <label>${escapeHtml(t('optimizationBisectGood'))}
          <input type="datetime-local" data-bisect-good>
        </label>
        <label>${escapeHtml(t('optimizationBisectBad'))}
          <input type="datetime-local" data-bisect-bad>
        </label>
      </div>
      <div id="opt-bisect-status" class="opt-bisect-status" role="status" aria-live="polite"></div>`;

    const { overlay, cleanup } = this._mountModal(
      t('optimizationBisectTitle'),
      bodyHtml,
      `
        <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
        <button type="button" class="confirm-btn" data-opt-start>${escapeHtml(t('optimizationBisectStart'))}</button>
      `,
    );

    const toLocalInput = (ms) => {
      const d = new Date(ms);
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    overlay.querySelector('[data-bisect-good]').value = toLocalInput(defaultGood);
    overlay.querySelector('[data-bisect-bad]').value = toLocalInput(defaultBad);

    const statusEl = overlay.querySelector('#opt-bisect-status');
    let plan = this.state.bisectPlan;

    const renderPlan = () => {
      if (!plan?.ok) {
        statusEl.innerHTML = `<p class="opt-plan-empty">${escapeHtml(plan?.error ?? t('optimizationBisectIdle'))}</p>`;
        return;
      }
      if (plan.complete) {
        statusEl.innerHTML = `<p><strong>${escapeHtml(t('optimizationBisectCulprit'))}</strong> ${escapeHtml(String(plan.culprit?.id ?? plan.culprit?.timestamp ?? ''))}</p>`;
        return;
      }
      statusEl.innerHTML = `
        <p>${escapeHtml(plan.instruction ?? '')}</p>
        <p><strong>${escapeHtml(t('optimizationBisectNext'))}</strong> ${escapeHtml(String(plan.next?.id ?? plan.next?.timestamp ?? ''))}</p>
        <p>${escapeHtml(t('optimizationBisectRemaining', { count: plan.remaining ?? 0 }))}</p>
        <div class="opt-bisect-verdicts">
          <button type="button" class="confirm-btn" data-bisect-good>${escapeHtml(t('optimizationBisectMarkGood'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-bisect-bad>${escapeHtml(t('optimizationBisectMarkBad'))}</button>
        </div>`;
      statusEl.querySelector('[data-bisect-good]')?.addEventListener('click', async () => {
        plan = await this.api.optimizationLoopBisectAdvance(plan, 'good');
        this.state.bisectPlan = plan;
        renderPlan();
      });
      statusEl.querySelector('[data-bisect-bad]')?.addEventListener('click', async () => {
        plan = await this.api.optimizationLoopBisectAdvance(plan, 'bad');
        this.state.bisectPlan = plan;
        renderPlan();
      });
    };

    overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', () => cleanup({}));
    overlay.querySelector('[data-opt-start]')?.addEventListener('click', async () => {
      const goodVal = overlay.querySelector('[data-bisect-good]').value;
      const badVal = overlay.querySelector('[data-bisect-bad]').value;
      const goodAt = goodVal ? new Date(goodVal).getTime() : NaN;
      const badAt = badVal ? new Date(badVal).getTime() : NaN;
      plan = await this.api.optimizationLoopBisectAdvance({ goodAt, badAt }, 'build');
      this.state.bisectPlan = plan;
      renderPlan();
    });
    renderPlan();
  }
}