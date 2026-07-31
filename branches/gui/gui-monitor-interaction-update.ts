// In-place DOM update helpers for the live monitor panel.
import { emptyState } from './gui-dom.js';
import { t } from './i18n.js';
import { SINGLE_PANEL_LAYOUTS } from './gui-monitor-parse.js';
import type { MonitorCard, MonitorLayoutId } from './gui-monitor-parse.js';
import type { MonitorInteractionHost } from './gui-monitor-interaction.js';

function updateTicker(host: MonitorInteractionHost, container: HTMLElement, cards: readonly MonitorCard[]): boolean {
  const strip = container.querySelector<HTMLElement>('.monitor-ticker');
  if (!strip) return false;
  strip.innerHTML = host.chips(cards);
  return true;
}

function updateSplit(host: MonitorInteractionHost, container: HTMLElement, cards: readonly MonitorCard[]): boolean {
  const strip = container.querySelector<HTMLElement>('.monitor-strip:not(.monitor-ticker)');
  if (!strip) return false;
  const metrics = cards.filter(card => card.id !== 'topProcesses');
  strip.innerHTML = metrics.length ? host.chips(metrics) : emptyState(t('noMetricPanels'));
  const procCard = cards.find(card => card.id === 'topProcesses');
  if (!procCard) return true;
  const article = container.querySelector('[data-field="topProcesses"]');
  return Boolean(article && host.updateTopProcessesCard(article));
}

function updateSinglePanel(host: MonitorInteractionHost, container: HTMLElement, cards: readonly MonitorCard[]): boolean {
  const index = host.settings.focusIndex;
  const current = cards[index];
  if (!current) return false;
  const article = container.querySelector(`[data-field="${current.id}"]`);
  if (!article) return false;
  if (current.id === 'topProcesses') {
    if (!host.updateTopProcessesCard(article)) return false;
  } else {
    const body = article.querySelector<HTMLElement>('.monitor-card-body');
    if (!body) return false;
    body.innerHTML = current.html;
  }
  container.querySelectorAll<HTMLElement>('[data-panel-index]').forEach(btn => {
    const active = Number(btn.dataset.panelIndex) === index;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  return true;
}

function updateGrid(host: MonitorInteractionHost, cards: readonly MonitorCard[]): boolean {
  const container = document.getElementById('monitor-content');
  if (!container) return false;
  for (const card of cards) {
    const article = container.querySelector(`[data-field="${card.id}"]`);
    if (!article) return false;
    if (card.id === 'topProcesses') {
      if (!host.updateTopProcessesCard(article)) return false;
      continue;
    }
    const body = article.querySelector<HTMLElement>('.monitor-card-body');
    if (!body) return false;
    body.innerHTML = card.html;
  }
  return true;
}

export function updateValuesInPlace(host: MonitorInteractionHost, cards: readonly MonitorCard[]): boolean {
  const container = document.getElementById('monitor-content');
  if (!container) return false;
  const layout = host.settings.layout;
  if (layout === 'ticker') return updateTicker(host, container, cards);
  if (layout === 'split') return updateSplit(host, container, cards);
  if (SINGLE_PANEL_LAYOUTS.has(layout as MonitorLayoutId)) return updateSinglePanel(host, container, cards);
  return updateGrid(host, cards);
}
