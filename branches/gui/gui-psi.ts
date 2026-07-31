// PSI dashboard: sparklines, slices, Flatpak/cgroup breakdown, triggers, remediation.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY, renderSparkline } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';

import {
  RESOURCES,
  actionError,
  actionSucceeded,
  badge,
  button,
  isRemediationAction,
  parsePsiSnapshot,
  psiLevelToSeverity,
  psiSparklineSeries,
} from './gui-psi-parse.js';
import type {
  NoticeLevel,
  PsiAction,
  PsiSnapshot,
  PsiViewOptions,
} from './gui-psi-parse.js';

export {
  parsePsiSnapshot,
  psiSparklineSeries,
} from './gui-psi-parse.js';

import { renderPsiHtml } from './gui-psi-render.js';

export class PsiView {
  readonly getPsiSnapshot: () => Promise<unknown>;
  readonly savePsiTriggers: PsiViewOptions['savePsiTriggers'];
  readonly updatePsiBaseline: () => Promise<unknown>;
  readonly applyPsiRemediation: PsiViewOptions['applyPsiRemediation'];
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  data: PsiSnapshot | null;
  busy: boolean;
  listeners: AbortController | null;

  constructor({
    getPsiSnapshot,
    savePsiTriggers,
    updatePsiBaseline,
    applyPsiRemediation,
    authenticateFresh,
    notify,
  }: PsiViewOptions) {
    this.getPsiSnapshot = getPsiSnapshot;
    this.savePsiTriggers = savePsiTriggers;
    this.updatePsiBaseline = updatePsiBaseline;
    this.applyPsiRemediation = applyPsiRemediation;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount(): void {
    this.root = document.getElementById('psi-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => void this.onClick(event), { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.busy = false;
  }

  async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-psi-refresh]')) {
      await this.refresh().catch(error => logWarn('PSI refresh failed:', error));
      return;
    }
    if (this.busy) return;
    const element = target.closest<HTMLButtonElement>('[data-psi-action]');
    if (!element) return;
    const action = element.dataset.psiAction;
    if (action !== 'baseline' && action !== 'remediate' && action !== 'toggle-trigger') return;
    this.busy = true;
    element.setAttribute('aria-busy', 'true');
    try {
      await this.runAction(action, element);
    } catch (error) {
      logWarn('PSI action failed:', error);
      this.notify?.(t('psiActionFailed'), 'error');
    } finally {
      this.busy = false;
      element.removeAttribute('aria-busy');
    }
  }

  private async runAction(action: PsiAction, element: HTMLButtonElement): Promise<void> {
    if (action === 'baseline') {
      await this.runBaseline();
      return;
    }
    if (action === 'remediate') {
      await this.runRemediation(element);
      return;
    }
    await this.toggleTrigger(element);
  }

  private async runBaseline(): Promise<void> {
    const result = await this.updatePsiBaseline();
    const ok = actionSucceeded(result);
    this.notify?.(ok ? t('psiBaselineUpdated') : (actionError(result) ?? t('psiActionFailed')), ok ? 'success' : 'error');
    if (ok) await this.refresh();
  }

  private async runRemediation(element: HTMLButtonElement): Promise<void> {
    const remediation = element.dataset.remediation;
    if (!isRemediationAction(remediation)) return;
    const actionId = remediation;
    if (actionId === 'drop_caches' || actionId === 'zram_compact') {
      const auth = await this.authenticateFresh();
      if (!isJsonObject(auth) || auth.ok !== true) {
        this.notify?.(t('psiAuthFailed'), 'warning');
        return;
      }
    }
    const result = await this.applyPsiRemediation(actionId);
    const ok = actionSucceeded(result);
    this.notify?.(ok ? t('psiRemediationOk') : (actionError(result) ?? t('psiActionFailed')), ok ? 'success' : 'error');
  }

  private async toggleTrigger(element: HTMLButtonElement): Promise<void> {
    const id = element.dataset.id;
    if (!id || !this.data?.triggers.some(trigger => trigger.id === id)) return;
    const triggers = this.data.triggers.map(trigger => (
      trigger.id === id ? { ...trigger, enabled: !trigger.enabled } : trigger
    ));
    const result = await this.savePsiTriggers(triggers);
    if (actionSucceeded(result)) await this.refresh();
    else this.notify?.(actionError(result) ?? t('psiActionFailed'), 'error');
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('psiSampling'));
    try {
      const data = parsePsiSnapshot(await this.getPsiSnapshot());
      if (!data) throw new TypeError('Invalid PSI snapshot');
      this.data = data;
      this.render();
    } catch (error) {
      logWarn('PSI fetch failed:', error);
      this.data = null;
      this.root.innerHTML = `<p>${escapeHtml(t('psiFailed'))}</p><button type="button" class="action-btn" data-psi-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      this.root.removeAttribute('aria-busy');
    }
  }

















  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = renderPsiHtml(this.data);
  }
}
