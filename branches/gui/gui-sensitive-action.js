// Reusable three-gate confirmation flow for boot/hardware-risk actions
// (currently: Kernel Parameter Manager). Reuses the existing
// .confirm-overlay/.confirm-dialog modal pattern and trapFocus already used
// by confirmProfileApply() in gui-renderer.js, rather than a new dialog
// system.
import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';

const GATE1_MS = 10_000;
const GATE2_MS = 10_000;
const GATE3_MS = 15_000;
const TICK_MS = 250;

export class SensitiveActionFlow {
  constructor({ authSession }) {
    this.authSession = authSession;
  }

  // descriptor: { title, dryRunHtml, dangerHtml, actionLabel }
  // run: async () => ({ success, stdout, stderr })
  async execute(descriptor, run) {
    const opener = document.activeElement;
    return new Promise((resolve) => {
      let releaseFocus = null;
      let overlay = null;
      let cancelled = false;

      const cleanup = (result) => {
        cancelled = true;
        releaseFocus?.();
        overlay?.remove();
        overlay = null;
        resolve(result);
      };

      const renderStage = (bodyHtml) => {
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
        const dialog = overlay.querySelector('.confirm-dialog');
        releaseFocus = trapFocus(dialog, () => cleanup({ success: false, cancelledByUser: true }), opener);
        return overlay;
      };

      const runDryRun = () => {
        renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dryRunHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-continue>${escapeHtml(t('sensitiveActionContinue'))}</button>
          </div>`);
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        overlay.querySelector('[data-sensitive-continue]').addEventListener('click', () => runGate(1));
        overlay.querySelector('[data-sensitive-continue]').focus();
      };

      const runGate = (gateNumber) => {
        const durationMs = gateNumber === 1 ? GATE1_MS : GATE2_MS;
        const startedAt = Date.now();
        renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dangerHtml}
          <p role="status" aria-live="polite" id="sensitive-gate-countdown"></p>
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-gate disabled>
              ${escapeHtml(t(gateNumber === 1 ? 'sensitiveActionGate1' : 'sensitiveActionGate2'))}
            </button>
          </div>`);
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        const gateButton = overlay.querySelector('[data-sensitive-gate]');
        const countdown = overlay.querySelector('#sensitive-gate-countdown');

        const tick = () => {
          if (cancelled) return;
          const remainingMs = Math.max(0, durationMs - (Date.now() - startedAt));
          countdown.textContent = remainingMs > 0
            ? t('sensitiveActionWait', { seconds: Math.ceil(remainingMs / 1000) })
            : t('sensitiveActionReady');
          if (remainingMs <= 0) {
            gateButton.disabled = false;
            return;
          }
          setTimeout(tick, TICK_MS);
        };
        tick();

        gateButton.addEventListener('click', async () => {
          gateButton.disabled = true;
          // Gate 1 always prompts; gate 2 reuses the soft password cache when valid (default 15s).
          const auth = await this.authSession.authenticate({ force: gateNumber === 1 });
          if (cancelled) return;
          if (!auth.ok) {
            cleanup({ success: false, error: auth.error || 'Authentication failed or was cancelled.' });
            return;
          }
          if (gateNumber === 1) runGate(2);
          else runFinalGate();
        });
      };

      const runFinalGate = () => {
        const startedAt = Date.now();
        renderStage(`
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
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        const checkbox = overlay.querySelector('[data-sensitive-checkbox]');
        const finalButton = overlay.querySelector('[data-sensitive-final]');
        const countdown = overlay.querySelector('#sensitive-gate-countdown');

        const updateFinalButton = () => {
          finalButton.disabled = checkbox.disabled || !checkbox.checked;
        };

        const tick = () => {
          if (cancelled) return;
          const remainingMs = Math.max(0, GATE3_MS - (Date.now() - startedAt));
          countdown.textContent = remainingMs > 0
            ? t('sensitiveActionWait', { seconds: Math.ceil(remainingMs / 1000) })
            : t('sensitiveActionReady');
          if (remainingMs <= 0) {
            checkbox.disabled = false;
            updateFinalButton();
            return;
          }
          setTimeout(tick, TICK_MS);
        };
        tick();

        checkbox.addEventListener('change', updateFinalButton);
        finalButton.addEventListener('click', async () => {
          finalButton.disabled = true;
          renderStage(`
            <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
            <p role="status" aria-live="assertive">${escapeHtml(t('sensitiveActionExecuting'))}</p>`);
          const result = await run();
          cleanup(result);
        });
      };

      runDryRun();
    });
  }
}
