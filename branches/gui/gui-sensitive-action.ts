// Reusable three-gate confirmation flow for boot/hardware-risk actions
// (currently: Kernel Parameter Manager). Reuses the existing
// .confirm-overlay/.confirm-dialog modal pattern and trapFocus already used
// by confirmProfileApply() in gui-renderer.js, rather than a new dialog
// system.
import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';

const GATE1_MS = 10_000;
const GATE2_MS = 10_000;
const GATE3_MS = 15_000;
const TICK_MS = 250;

export interface SensitiveActionDescriptor {
  readonly title: string;
  readonly dryRunHtml: string;
  readonly dangerHtml: string;
  readonly actionLabel: string;
}

export interface SensitiveActionResult {
  readonly success: boolean;
  readonly cancelledByUser?: boolean;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly error?: string;
}

interface AuthenticationResult {
  readonly ok: boolean;
  readonly error?: string;
}

interface AuthenticationSession {
  authenticate(options: { force: boolean }): Promise<AuthenticationResult>;
}

interface SensitiveActionFlowOptions {
  readonly authSession: AuthenticationSession;
}

function requiredElement<ElementType extends Element>(
  root: ParentNode,
  selector: string,
): ElementType {
  const element = root.querySelector<ElementType>(selector);
  if (!element) throw new Error(`Sensitive action dialog is missing ${selector}`);
  return element;
}

interface GateContext {
  readonly descriptor: SensitiveActionDescriptor;
  readonly renderStage: (bodyHtml: string) => HTMLDivElement;
  readonly cleanup: (result: SensitiveActionResult) => void;
  readonly isCancelled: () => boolean;
  readonly authenticate: (options: { force: boolean }) => Promise<AuthenticationResult>;
  readonly run: () => Promise<SensitiveActionResult>;
  readonly onGateAdvance: (next: 1 | 2 | 'final') => void;
}

function bindCancel(stage: HTMLDivElement, cleanup: (result: SensitiveActionResult) => void): void {
  requiredElement<HTMLButtonElement>(stage, '[data-sensitive-cancel]')
    .addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
}

function startCountdown(
  isCancelled: () => boolean,
  durationMs: number,
  countdown: HTMLElement,
  onReady: () => void,
): void {
  const startedAt = Date.now();
  const tick = (): void => {
    if (isCancelled()) return;
    const remainingMs = Math.max(0, durationMs - (Date.now() - startedAt));
    countdown.textContent = remainingMs > 0
      ? t('sensitiveActionWait', { seconds: Math.ceil(remainingMs / 1000) })
      : t('sensitiveActionReady');
    if (remainingMs <= 0) {
      onReady();
      return;
    }
    setTimeout(tick, TICK_MS);
  };
  tick();
}

function runDryRunStage(ctx: GateContext): void {
  const { descriptor, renderStage, cleanup, onGateAdvance } = ctx;
  const stage = renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dryRunHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-continue>${escapeHtml(t('sensitiveActionContinue'))}</button>
          </div>`);
  bindCancel(stage, cleanup);
  const continueButton = requiredElement<HTMLButtonElement>(stage, '[data-sensitive-continue]');
  continueButton.addEventListener('click', () => onGateAdvance(1));
  continueButton.focus();
}

function runNumberedGate(ctx: GateContext, gateNumber: 1 | 2): void {
  const { descriptor, renderStage, cleanup, isCancelled, authenticate, onGateAdvance } = ctx;
  const durationMs = gateNumber === 1 ? GATE1_MS : GATE2_MS;
  const stage = renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dangerHtml}
          <p role="status" aria-live="polite" id="sensitive-gate-countdown"></p>
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-gate disabled>
              ${escapeHtml(t(gateNumber === 1 ? 'sensitiveActionGate1' : 'sensitiveActionGate2'))}
            </button>
          </div>`);
  bindCancel(stage, cleanup);
  const gateButton = requiredElement<HTMLButtonElement>(stage, '[data-sensitive-gate]');
  const countdown = requiredElement<HTMLElement>(stage, '#sensitive-gate-countdown');
  startCountdown(isCancelled, durationMs, countdown, () => {
    gateButton.disabled = false;
  });
  gateButton.addEventListener('click', async () => {
    gateButton.disabled = true;
    // Gate 1 always prompts; gate 2 reuses the soft password cache when valid (default 15s).
    const auth = await authenticate({ force: gateNumber === 1 });
    if (isCancelled()) return;
    if (!auth.ok) {
      cleanup({ success: false, error: auth.error || 'Authentication failed or was cancelled.' });
      return;
    }
    onGateAdvance(gateNumber === 1 ? 2 : 'final');
  });
}

function runFinalGateStage(ctx: GateContext): void {
  const { descriptor, renderStage, cleanup, isCancelled, run } = ctx;
  const stage = renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dangerHtml}
          <p role="status" aria-live="polite" id="sensitive-gate-countdown"></p>
          <label class="confirm-final-checkbox">
            <input type="checkbox" data-sensitive-checkbox disabled>
            ${escapeHtml(t('sensitiveActionFinalCheckbox'))}
          </label>
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-final disabled>
              ${escapeHtml(descriptor.actionLabel)}
            </button>
          </div>`);
  bindCancel(stage, cleanup);
  const checkbox = requiredElement<HTMLInputElement>(stage, '[data-sensitive-checkbox]');
  const finalButton = requiredElement<HTMLButtonElement>(stage, '[data-sensitive-final]');
  const countdown = requiredElement<HTMLElement>(stage, '#sensitive-gate-countdown');
  const updateFinalButton = (): void => {
    finalButton.disabled = checkbox.disabled || !checkbox.checked;
  };
  startCountdown(isCancelled, GATE3_MS, countdown, () => {
    checkbox.disabled = false;
    updateFinalButton();
  });
  checkbox.addEventListener('change', updateFinalButton);
  finalButton.addEventListener('click', async () => {
    finalButton.disabled = true;
    renderStage(`
            <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
            <p role="status" aria-live="assertive">${escapeHtml(t('sensitiveActionExecuting'))}</p>`);
    try {
      cleanup(await run());
    } catch (error) {
      cleanup({ success: false, error: sanitizeErrorMessage(error) });
    }
  });
}

export class SensitiveActionFlow {
  readonly authSession: AuthenticationSession;

  constructor({ authSession }: SensitiveActionFlowOptions) {
    this.authSession = authSession;
  }

  // descriptor: { title, dryRunHtml, dangerHtml, actionLabel }
  // run: async () => ({ success, stdout, stderr })
  async execute(
    descriptor: SensitiveActionDescriptor,
    run: () => Promise<SensitiveActionResult>,
  ): Promise<SensitiveActionResult> {
    const opener = document.activeElement;
    return new Promise<SensitiveActionResult>((resolve) => {
      let releaseFocus: (() => void) | null = null;
      let overlay: HTMLDivElement | null = null;
      let cancelled = false;

      const cleanup = (result: SensitiveActionResult): void => {
        cancelled = true;
        releaseFocus?.();
        overlay?.remove();
        overlay = null;
        resolve(result);
      };

      const renderStage = (bodyHtml: string): HTMLDivElement => {
        overlay?.remove();
        overlay = document.createElement('div');
        overlay.className = 'confirm-overlay';
        overlay.innerHTML = `
          <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="sensitive-action-title" tabindex="-1">
            ${bodyHtml}
          </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) cleanup({ success: false, cancelledByUser: true });
        });
        const dialog = requiredElement<HTMLElement>(overlay, '.confirm-dialog');
        releaseFocus = trapFocus(dialog, () => cleanup({ success: false, cancelledByUser: true }), opener);
        return overlay;
      };

      const ctx: GateContext = {
        descriptor,
        renderStage,
        cleanup,
        isCancelled: () => cancelled,
        authenticate: (options) => this.authSession.authenticate(options),
        run,
        onGateAdvance: (next) => {
          if (next === 'final') runFinalGateStage(ctx);
          else runNumberedGate(ctx, next);
        },
      };

      runDryRunStage(ctx);
    });
  }
}
