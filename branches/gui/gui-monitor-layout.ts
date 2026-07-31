// Monitor card layout HTML builders.
import { escapeHtml, emptyState } from './gui-dom.js';
import { t } from './i18n.js';
import { chartAccessibleSummary } from './a11y.js';
import type { MonitorCard, MonitorLayoutId } from './gui-monitor-parse.js';

export function cardHtml(card: MonitorCard): string {
  const headingId = `monitor-card-${card.id}-title`;
  const descId = `monitor-card-${card.id}-desc`;
  const alt = chartAccessibleSummary({ label: card.title, value: card.summary, trend: 'stable' });
  return `
      <article class="monitor-card" data-field="${card.id}" aria-labelledby="${headingId}" aria-describedby="${descId}">
        <h4 id="${headingId}">${escapeHtml(card.title)}</h4>
        <span id="${descId}" class="sr-only">${escapeHtml(alt)}</span>
        <div class="monitor-card-body">${card.html}</div>
      </article>`;
}

export function chips(cards: readonly MonitorCard[]): string {
  return cards.map(card => `
      <span class="monitor-chip">
        <em>${escapeHtml(card.short)}</em>${escapeHtml(card.summary)}
      </span>`).join('');
}

export function renderSinglePanel(cards: readonly MonitorCard[], layout: MonitorLayoutId, focusIndex: number): string {
  const index = focusIndex;
  const current = cards[index];
  if (!current) return emptyState(t('noMetricPanels'));

  if (layout === 'focus') {
    const prev = (index - 1 + cards.length) % cards.length;
    const next = (index + 1) % cards.length;
    return `
        <nav class="monitor-focus-nav" aria-label="${t('monitorPanels')}">
          <button type="button" class="seg-btn" data-panel-index="${prev}" aria-label="${t('previousPanel')}">←</button>
          <span>${escapeHtml(t('panelOf', { title: current.title, index: index + 1, total: cards.length }))}</span>
          <button type="button" class="seg-btn" data-panel-index="${next}" aria-label="${t('nextPanel')}">→</button>
        </nav>
        ${cardHtml(current)}`;
  }

  const nav = cards.map((card, i) => `
      <button type="button"
              class="monitor-nav-item${i === index ? ' active' : ''}"
              data-panel-index="${i}"
              aria-pressed="${i === index}">${escapeHtml(card.title)}</button>`).join('');
  return `<nav class="monitor-nav" aria-label="${t('monitorPanels')}">${nav}</nav>${cardHtml(current)}`;
}

export function renderSplit(cards: readonly MonitorCard[]): string {
  const metrics = cards.filter(card => card.id !== 'topProcesses');
  const processes = cards.find(card => card.id === 'topProcesses');

  const top = `<div class="monitor-strip">${metrics.length
    ? chips(metrics)
    : emptyState(t('noMetricPanels'))}</div>`;

  const bottom = processes
    ? cardHtml(processes)
    : `<article class="monitor-card"><h4>${escapeHtml(t('processDockTitle'))}</h4>
           ${emptyState(t('enableTopProcesses'))}</article>`;
  return top + bottom;
}

export function renderTicker(cards: readonly MonitorCard[]): string {
  return `<div class="monitor-strip monitor-ticker">${chips(cards)}</div>`;
}

export function layoutBodyHtml(
  cards: readonly MonitorCard[],
  layout: MonitorLayoutId,
  focusIndex: number,
): string {
  if (layout === 'split') return renderSplit(cards);
  if (layout === 'ticker') return renderTicker(cards);
  // single-panel layouts handled by caller via SINGLE_PANEL_LAYOUTS
  return renderSinglePanel(cards, layout, focusIndex);
}
