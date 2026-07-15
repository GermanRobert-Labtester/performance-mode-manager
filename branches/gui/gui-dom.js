// Small DOM helpers shared by the renderer, the monitor, and the process list.
//
// Security contract: any dynamic string that ends up inside a template must go
// through escapeHtml() first. updateHtml() only accepts pre-built markup that
// follows that rule — never pass raw user/system strings as html.

import { truncate as sharedTruncate, formatPercent, toFiniteNumber } from '../shared/format.js';
import { warn as logWarn, error as logError } from './log.js';

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
  '/': '&#x2F;'
};

export function escapeHtml(value) {
  // Coerce symbols/objects safely and strip C0 controls that can confuse parsers.
  const text = String(value ?? '')
    // eslint-disable-next-line no-control-regex -- intentional control-char strip
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return text.replace(/[&<>"'`/]/g, char => ESCAPE_MAP[char] ?? char);
}

const renderedHtml = new WeakMap();

// Avoid replacing a subtree when its rendered output is unchanged. This keeps
// focus/selection stable and removes needless layout work during polling.
// Callers must pass already-escaped markup (see escapeHtml).
export function updateHtml(element, html) {
  if (!element) return false;
  if (typeof html !== 'string') {
    logWarn('updateHtml ignored non-string markup');
    return false;
  }
  if (renderedHtml.get(element) === html) return false;
  // Defense in depth: block accidental script injection if a caller forgets
  // escapeHtml for a dynamic fragment.
  if (
    /<script[\s>]/i.test(html)
    || /\bon\w+\s*=/i.test(html)
    || /javascript:/i.test(html)
    || /data:text\/html/i.test(html)
  ) {
    logError('updateHtml blocked potentially unsafe markup');
    return false;
  }
  // Avoid synchronous layout thrash when the document is hidden.
  if (typeof document !== 'undefined' && document.hidden) {
    element.innerHTML = html;
    renderedHtml.set(element, html);
    return true;
  }
  element.innerHTML = html;
  renderedHtml.set(element, html);
  return true;
}

export function clamp(percent) {
  return Math.min(100, Math.max(0, toFiniteNumber(percent, 0)));
}

// Bars carry a load class rather than a hard-coded color so the accent can come
// from the active monitor style, while a machine under real pressure still goes
// amber and then red no matter which style is selected.
export function loadLevel(percent) {
  if (percent > 70) return 'high';
  if (percent > 50) return 'mid';
  return 'low';
}

export function bar(percent, { label = '', precision = 0 } = {}) {
  const value = clamp(percent);
  const rounded = Math.round(value);
  const text = formatPercent(value, precision);
  const labelAttr = label ? ` aria-label="${escapeHtml(`${label}: ${text}`)}"` : ` aria-valuetext="${escapeHtml(text)}"`;
  return `<div class="bar-container" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${rounded}"${labelAttr}>
    <div class="bar" data-load="${loadLevel(value)}" style="width:${value}%"></div>
    <span class="sr-only">${escapeHtml(label ? `${label} ${text}` : text)}</span>
  </div>`;
}

// Match TUI truncation (single ellipsis character, shared implementation).
export function truncate(text, max) {
  return sharedTruncate(text, max);
}

// Names are full command lines, so the program is the basename of the first
// token — not the last, which is just whatever argument came at the end.
export function programName(commandLine) {
  const executable = String(commandLine ?? '?').trim().split(/\s+/)[0] || '?';
  return executable.split('/').pop() || executable;
}

export function loadingState(message, { error = false, skeleton = false } = {}) {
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

export function emptyState(message, { icon = '○' } = {}) {
  return `<div class="empty-state custom-empty" role="status">
    <span class="empty-state-icon" aria-hidden="true">${escapeHtml(icon)}</span>
    <p class="empty-state-message">${escapeHtml(message)}</p>
  </div>`;
}

// Lightweight tooltip markup for static help text (screen-reader friendly).
export function tooltip(triggerHtml, tipText) {
  return `<span class="ui-tooltip" tabindex="0" role="button" aria-describedby="">
    ${triggerHtml}
    <span class="ui-tooltip-content" role="tooltip">${escapeHtml(tipText)}</span>
  </span>`;
}
