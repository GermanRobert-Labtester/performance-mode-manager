// Small DOM helpers shared by the renderer, the monitor, and the process list.
//
// Security contract: any dynamic string that ends up inside a template must go
// through escapeHtml() first. updateHtml() only accepts pre-built markup that
// follows that rule — never pass raw user/system strings as html.

import { formatPercent } from '../shared/format.js';
import { escapeHtml } from '../shared/html-escape.js';
import { clamp, truncate } from './renderer-contracts.js';
import { trapFocus } from './a11y.js';
import { warn as logWarn, error as logError } from './log.js';

export { escapeHtml, clamp, truncate };

const renderedHtml = new WeakMap<object, string>();

// Avoid replacing a subtree when its rendered output is unchanged. This keeps
// focus/selection stable and removes needless layout work during polling.
// Callers must pass already-escaped markup (see escapeHtml).
function isUnsafeMarkup(html: string): boolean {
  return (
    /<script[\s>]/i.test(html)
    || /\bon\w+\s*=/i.test(html)
    || /javascript:/i.test(html)
    || /data:text\/html/i.test(html)
  );
}

export function updateHtml(
  element: { innerHTML: string } | null | undefined,
  html: unknown,
): boolean {
  if (!element) return false;
  if (typeof html !== 'string') {
    logWarn('updateHtml ignored non-string markup');
    return false;
  }
  if (renderedHtml.get(element) === html) return false;
  // Defense in depth: block accidental script injection if a caller forgets
  // escapeHtml for a dynamic fragment.
  if (isUnsafeMarkup(html)) {
    logError('updateHtml blocked potentially unsafe markup');
    return false;
  }
  // Document-hidden path still writes: callers poll while backgrounded and
  // need the latest markup ready when the tab is shown again.
  element.innerHTML = html;
  renderedHtml.set(element, html);
  return true;
}

// Bars carry a load class rather than a hard-coded color so the accent can come
// from the active monitor style, while a machine under real pressure still goes
// amber and then red no matter which style is selected.
export function loadLevel(percent: number): 'high' | 'mid' | 'low' {
  if (percent > 70) return 'high';
  if (percent > 50) return 'mid';
  return 'low';
}

export function bar(
  percent: unknown,
  { label = '', precision = 0 }: { label?: string; precision?: number } = {},
): string {
  const value = clamp(percent);
  const rounded = Math.round(value);
  const text = formatPercent(value, precision);
  const labelAttr = label ? ` aria-label="${escapeHtml(`${label}: ${text}`)}"` : ` aria-valuetext="${escapeHtml(text)}"`;
  return `<div class="bar-container" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${rounded}"${labelAttr}>
    <div class="bar" data-load="${loadLevel(value)}" style="width:${value}%"></div>
    <span class="sr-only">${escapeHtml(label ? `${label} ${text}` : text)}</span>
  </div>`;
}

/**
 * L-02 / U-01: themed in-app confirm that replaces native `window.confirm`.
 * Uses the same overlay/dialog pattern as profile and sensitive-action modals.
 */
export function themedConfirm(
  message: string,
  {
    title = 'Confirm',
    confirmLabel = 'Continue',
    cancelLabel = 'Cancel',
    danger = false,
  }: {
    readonly title?: string;
    readonly confirmLabel?: string;
    readonly cancelLabel?: string;
    readonly danger?: boolean;
  } = {},
): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const lines = String(message ?? '')
      .split('\n')
      .map((line) => `<p>${escapeHtml(line || '\u00a0')}</p>`)
      .join('');
    const confirmClass = danger ? 'confirm-btn confirm-btn-danger' : 'confirm-btn';
    overlay.innerHTML = `
      <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="themed-confirm-title" tabindex="-1">
        <h3 id="themed-confirm-title">${escapeHtml(title)}</h3>
        <div id="themed-confirm-body">${lines}</div>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn" data-themed-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="button" class="${confirmClass}" data-themed-ok>${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    let releaseFocus = () => {};
    const cleanup = (ok: boolean): void => {
      releaseFocus();
      overlay.remove();
      resolve(ok);
    };

    overlay.querySelector('[data-themed-cancel]')?.addEventListener('click', () => cleanup(false));
    overlay.querySelector('[data-themed-ok]')?.addEventListener('click', () => cleanup(true));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(false);
    });

    document.body.appendChild(overlay);
    const dialog = overlay.querySelector<HTMLElement>('.confirm-dialog');
    if (!dialog) {
      cleanup(false);
      return;
    }
    // UIUX-01: trapFocus restores keyboard focus to the opener on dismiss
    // (Escape / cancel / confirm) instead of leaving focus on document.body.
    releaseFocus = trapFocus(dialog, () => cleanup(false), opener);
    overlay.querySelector<HTMLElement>('[data-themed-ok]')?.focus();
  });
}

// Names are full command lines, so the program is the basename of the first
// token — not the last, which is just whatever argument came at the end.
export function programName(commandLine: unknown): string {
  const executable = String(commandLine ?? '?').trim().split(/\s+/)[0] || '?';
  return executable.split('/').pop() || executable;
}

export function loadingState(
  message: unknown,
  { error = false, skeleton = false }: { error?: boolean; skeleton?: boolean } = {},
): string {
  const role = error ? 'alert' : 'status';
  const live = error ? 'assertive' : 'polite';
  const skeletonHtml = skeleton
    ? '<div class="loading-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>'
    : '';
  return `<div class="loading${error ? ' loading-error' : ''}" role="${role}" aria-live="${live}">
    ${skeletonHtml}
    <p class="loading-message">${escapeHtml(message)}</p>
  </div>`;
}

export function emptyState(message: unknown, { icon = '○' }: { icon?: string } = {}): string {
  return `<div class="empty-state custom-empty" role="status">
    <span class="empty-state-icon" aria-hidden="true">${escapeHtml(icon)}</span>
    <p class="empty-state-message">${escapeHtml(message)}</p>
  </div>`;
}

/** Shared intelligence-panel section chrome (title escaped; body is pre-built HTML). */
export function section(title: unknown, body: string): string {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

// Lightweight tooltip markup for static help text (screen-reader friendly).
export function tooltip(triggerHtml: string, tipText: unknown): string {
  return `<span class="ui-tooltip" tabindex="0" role="button" aria-describedby="">
    ${triggerHtml}
    <span class="ui-tooltip-content" role="tooltip">${escapeHtml(tipText)}</span>
  </span>`;
}
