// The GUI's Kernel Parameter Manager: lists KNOWN_KERNEL_PARAMS with
// current/pending values and routes every change through the three-gate
// SensitiveActionFlow, since these mutations are boot-risk-tier.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function parseValue(cmdline, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escapedKey}=([^\\s]+)`).exec(cmdline ?? '');
  return match ? match[1] : null;
}

export class KernelParamsView {
  constructor({ getKnownParams, getCurrentCmdline, applyKernelParam, sensitiveActionFlow, notify }) {
    this.getKnownParams = getKnownParams;
    this.getCurrentCmdline = getCurrentCmdline;
    this.applyKernelParam = applyKernelParam;
    this.sensitiveActionFlow = sensitiveActionFlow;
    this.notify = notify;
    this.root = null;
    this.params = [];
    this.cmdline = { booted: '', pending: '' };
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('kernel-params-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kernel-param-change]');
      if (btn) this.changeParam(btn.dataset.kernelParamChange);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('kernelParamsLoading'), { skeleton: true });
    try {
      const [params, cmdline] = await Promise.all([this.getKnownParams(), this.getCurrentCmdline()]);
      this.params = Array.isArray(params) ? params : [];
      this.cmdline = cmdline && typeof cmdline === 'object' ? cmdline : { booted: '', pending: '' };
    } catch (e) {
      logWarn('Kernel params fetch failed:', e);
      this.root.innerHTML = loadingState(t('kernelParamsFailed'), { error: true });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    if (this.params.length === 0) {
      this.root.innerHTML = emptyState(t('kernelParamsEmpty'), { icon: '⚙' });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    const rows = this.params.map(param => {
      const bootedValue = parseValue(this.cmdline.booted, param.key);
      const pendingValue = parseValue(this.cmdline.pending, param.key);
      const pendingNote = pendingValue !== bootedValue
        ? `<span class="pill">${escapeHtml(t('kernelParamsPendingReboot'))}</span>`
        : '';
      return `
        <div class="service-item${param.dangerLevel === 'high' ? ' service-item-caution' : ''}" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">${escapeHtml(param.label)}
                <span class="impact-indicator impact-${param.dangerLevel === 'high' ? 'high' : 'medium'}">${escapeHtml(param.dangerLevel)}</span>
              </span>
              <span class="item-description">${escapeHtml(param.description)}</span>
              <span class="item-description">${escapeHtml(t('kernelParamsCurrent'))}: <code>${escapeHtml(bootedValue ?? t('kernelParamsUnset'))}</code> ${pendingNote}</span>
            </div>
            <div class="service-item-actions">
              <button type="button" class="action-btn" data-kernel-param-change="${escapeHtml(param.key)}">${escapeHtml(t('kernelParamsChange'))}</button>
            </div>
          </div>
        </div>`;
    }).join('');
    this.root.innerHTML = `<div class="services-list" role="list">${rows}</div>`;
    this.root.setAttribute('aria-busy', 'false');
  }

  async changeParam(key) {
    const param = this.params.find(p => p.key === key);
    if (!param) return;
    const bootedValue = parseValue(this.cmdline.booted, key);
    const newValue = window.prompt(
      `${param.label}\n${t('kernelParamsValueHint')}: ${param.valueHint}\n\n${t('kernelParamsEnterValue')}`,
      bootedValue ?? ''
    );
    if (newValue === null) return; // user cancelled the prompt
    const trimmed = newValue.trim();
    const nextValue = trimmed.length === 0 ? null : trimmed;

    const descriptor = {
      title: t('kernelParamsChangeTitle', { label: param.label }),
      dryRunHtml: `
        <p>${escapeHtml(param.effect)}</p>
        <p><strong>${escapeHtml(t('kernelParamsCurrent'))}:</strong> <code>${escapeHtml(bootedValue ?? t('kernelParamsUnset'))}</code></p>
        <p><strong>${escapeHtml(t('kernelParamsProposed'))}:</strong> <code>${escapeHtml(nextValue ?? t('kernelParamsUnset'))}</code></p>
        <p class="confirm-risks">${escapeHtml(t('kernelParamsRebootNote'))}</p>`,
      dangerHtml: `
        <p class="confirm-risks"><strong>${escapeHtml(t('pleaseNote'))}</strong></p>
        <p>${escapeHtml(param.sideEffects)}</p>`,
      actionLabel: t('kernelParamsApply')
    };

    const result = await this.sensitiveActionFlow.execute(descriptor, () => this.applyKernelParam(key, nextValue));
    if (result.cancelledByUser) return;
    if (result.success) {
      this.notify(t('kernelParamsSuccess'), 'success');
    } else {
      this.notify(t('kernelParamsFailure', { error: result.stderr || result.error || 'unknown error' }), 'error');
    }
    await this.refresh();
  }
}
