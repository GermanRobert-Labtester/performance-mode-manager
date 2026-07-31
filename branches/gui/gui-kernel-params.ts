// The GUI's Kernel Parameter Manager: lists KNOWN_KERNEL_PARAMS with
// current/pending values and routes every change through the three-gate
// SensitiveActionFlow, since these mutations are boot-risk-tier.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import {
  type SensitiveActionDescriptor,
  type SensitiveActionFlow,
  type SensitiveActionResult,
} from './gui-sensitive-action.js';
import { textValue } from './renderer-contracts.js';

type NoticeLevel = 'error' | 'success';

interface KernelParam {
  readonly key: string;
  readonly label: string;
  readonly valueHint: string;
  readonly description: string;
  readonly effect: string;
  readonly dangerLevel: 'high' | 'medium';
  readonly sideEffects: string;
}

interface KernelCmdline {
  readonly booted: string;
  readonly pending: string;
}

interface KernelParamsViewOptions {
  readonly getKnownParams: () => Promise<unknown>;
  readonly getCurrentCmdline: () => Promise<unknown>;
  readonly applyKernelParam: (key: string, value: string | null) => Promise<SensitiveActionResult>;
  readonly sensitiveActionFlow: SensitiveActionFlow;
  readonly notify: (message: string, level: NoticeLevel) => void;
}


function parseKnownParams(value: unknown): KernelParam[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return [];
    const row = candidate as Record<string, unknown>;
    const key = textValue(row.key);
    const label = textValue(row.label);
    if (!key || !label) return [];
    return [{
      key,
      label,
      valueHint: textValue(row.valueHint) ?? '',
      description: textValue(row.description) ?? '',
      effect: textValue(row.effect) ?? '',
      dangerLevel: row.dangerLevel === 'high' ? 'high' as const : 'medium' as const,
      sideEffects: textValue(row.sideEffects) ?? '',
    }];
  });
}

function parseCmdline(value: unknown): KernelCmdline {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { booted: '', pending: '' };
  }
  const row = value as Record<string, unknown>;
  return {
    booted: typeof row.booted === 'string' ? row.booted : '',
    pending: typeof row.pending === 'string' ? row.pending : '',
  };
}

function parseValue(cmdline: string, key: string): string | null {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escapedKey}=([^\\s]+)`).exec(cmdline ?? '');
  return match ? match[1] : null;
}

export class KernelParamsView {
  readonly getKnownParams: () => Promise<unknown>;
  readonly getCurrentCmdline: () => Promise<unknown>;
  readonly applyKernelParam: (key: string, value: string | null) => Promise<SensitiveActionResult>;
  readonly sensitiveActionFlow: SensitiveActionFlow;
  readonly notify: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  params: KernelParam[];
  cmdline: KernelCmdline;
  listeners: AbortController | null;

  constructor({ getKnownParams, getCurrentCmdline, applyKernelParam, sensitiveActionFlow, notify }: KernelParamsViewOptions) {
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

  mount(): void {
    this.root = document.getElementById('kernel-params-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest<HTMLElement>('[data-kernel-param-change]');
      const key = btn?.dataset.kernelParamChange;
      if (key) void this.changeParam(key);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('kernelParamsLoading'), { skeleton: true });
    try {
      const [params, cmdline] = await Promise.all([this.getKnownParams(), this.getCurrentCmdline()]);
      this.params = parseKnownParams(params);
      this.cmdline = parseCmdline(cmdline);
    } catch (e) {
      logWarn('Kernel params fetch failed:', e);
      this.root.innerHTML = loadingState(t('kernelParamsFailed'), { error: true });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render(): void {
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

  async changeParam(key: string): Promise<void> {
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

    const descriptor: SensitiveActionDescriptor = {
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
