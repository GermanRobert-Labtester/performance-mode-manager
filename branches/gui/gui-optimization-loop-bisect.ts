// Bisect modal UI for OptimizationLoopUI.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { cloneJsonRecord } from '../shared/safe-json.js';
import { parseBisectPlan } from './gui-optimization-loop-parse.js';
import type {
  ModalHandle,
  OptimizationApi,
  OptimizationState,
} from './gui-optimization-loop-parse.js';

export type BisectModalHost = {
  api: OptimizationApi;
  state: OptimizationState;
  mountModal(
    title: string,
    bodyHtml: string,
    actionsHtml: string,
    onDismiss?: () => void,
  ): ModalHandle;
};

function toLocalInput(milliseconds: number): string {
  const date = new Date(milliseconds);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function renderBisectPlanHtml(plan: ReturnType<typeof parseBisectPlan>): string {
  if (!plan?.ok) {
    return `<p class="opt-plan-empty">${escapeHtml(plan?.error ?? t('optimizationBisectIdle'))}</p>`;
  }
  if (plan.complete) {
    return `<p><strong>${escapeHtml(t('optimizationBisectCulprit'))}</strong> ${escapeHtml(plan.culpritLabel)}</p>`;
  }
  return `
        <p>${escapeHtml(plan.instruction)}</p>
        <p><strong>${escapeHtml(t('optimizationBisectNext'))}</strong> ${escapeHtml(plan.nextLabel)}</p>
        <p>${escapeHtml(t('optimizationBisectRemaining', { count: plan.remaining }))}</p>
        <div class="opt-bisect-verdicts">
          <button type="button" class="confirm-btn" data-bisect-good>${escapeHtml(t('optimizationBisectMarkGood'))}</button>
          <button type="button" class="confirm-btn confirm-btn-danger" data-bisect-bad>${escapeHtml(t('optimizationBisectMarkBad'))}</button>
        </div>`;
}

function wireVerdictButtons(
  statusElement: HTMLElement,
  plan: ReturnType<typeof parseBisectPlan>,
  onAdvance: (verdict: 'good' | 'bad') => void,
): void {
  if (!plan?.ok || plan.complete) return;
  statusElement.querySelector('[data-bisect-good]')?.addEventListener('click', () => onAdvance('good'));
  statusElement.querySelector('[data-bisect-bad]')?.addEventListener('click', () => onAdvance('bad'));
}

export async function showBisectModalUi(host: BisectModalHost): Promise<void> {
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

  const { overlay, cleanup } = host.mountModal(
    t('optimizationBisectTitle'),
    bodyHtml,
    `
        <button type="button" class="confirm-btn" data-opt-cancel>${escapeHtml(t('cancel'))}</button>
        <button type="button" class="confirm-btn" data-opt-start>${escapeHtml(t('optimizationBisectStart'))}</button>
      `,
  );

  const goodInput = overlay.querySelector<HTMLInputElement>('[data-bisect-good]');
  const badInput = overlay.querySelector<HTMLInputElement>('[data-bisect-bad]');
  const statusElement = overlay.querySelector<HTMLElement>('#opt-bisect-status');
  if (!goodInput || !badInput || !statusElement) {
    cleanup();
    return;
  }
  goodInput.value = toLocalInput(defaultGood);
  badInput.value = toLocalInput(defaultBad);
  let plan = host.state.bisectPlan;

  const renderPlan = (): void => {
    statusElement.innerHTML = renderBisectPlanHtml(plan);
    wireVerdictButtons(statusElement, plan, (verdict) => {
      void advance(verdict);
    });
  };

  const advance = async (verdict: 'good' | 'bad'): Promise<void> => {
    if (!plan) return;
    plan = parseBisectPlan(await host.api.optimizationLoopBisectAdvance(plan.raw, verdict));
    host.state.bisectPlan = plan;
    renderPlan();
  };

  overlay.querySelector('[data-opt-cancel]')?.addEventListener('click', cleanup);
  overlay.querySelector('[data-opt-start]')?.addEventListener('click', () => {
    void startBisect(host, goodInput, badInput, statusElement, (next) => {
      plan = next;
      host.state.bisectPlan = plan;
      renderPlan();
    });
  });
  renderPlan();
}

async function startBisect(
  host: BisectModalHost,
  goodInput: HTMLInputElement,
  badInput: HTMLInputElement,
  statusElement: HTMLElement,
  onPlan: (plan: ReturnType<typeof parseBisectPlan>) => void,
): Promise<void> {
  const goodAt = goodInput.value ? new Date(goodInput.value).getTime() : Number.NaN;
  const badAt = badInput.value ? new Date(badInput.value).getTime() : Number.NaN;
  const invalidRange = !Number.isFinite(goodAt) || !Number.isFinite(badAt) || goodAt >= badAt;
  if (invalidRange) {
    statusElement.innerHTML = `<p class="opt-plan-empty">${escapeHtml(t('optimizationBisectIdle'))}</p>`;
    return;
  }
  const window = cloneJsonRecord({ goodAt, badAt });
  if (!window) return;
  onPlan(parseBisectPlan(await host.api.optimizationLoopBisectAdvance(window, 'build')));
}
