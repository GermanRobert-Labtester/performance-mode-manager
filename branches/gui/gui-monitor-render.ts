// Monitor main render path.
import { escapeHtml, loadingState } from './gui-dom.js';
import { t } from './i18n.js';
import { SINGLE_PANEL_LAYOUTS } from './gui-monitor-parse.js';
import type { MonitorCard, MonitorSettings } from './gui-monitor-parse.js';

export type MonitorRenderHost = {
  settings: MonitorSettings;
  renderFingerprint: string;
  correlationTip: string | null;
  anyFieldEnabled(): boolean;
  buildCards(): MonitorCard[];
  layoutFingerprint(): string;
  updateValuesInPlace(cards: readonly MonitorCard[]): boolean;
  renderSinglePanel(cards: readonly MonitorCard[], layout: string): string;
  renderSplit(cards: readonly MonitorCard[]): string;
  renderTicker(cards: readonly MonitorCard[]): string;
  cardHtml(card: MonitorCard): string;
};

export function renderMonitor(host: MonitorRenderHost): void {
    const container = document.getElementById('monitor-content');
    if (!container) return;
    if (!host.anyFieldEnabled()) {
      container.innerHTML = loadingState(t('enableParameters'));
      host.renderFingerprint = '';
      return;
    }

    const cards = host.buildCards();
    if (cards.length === 0) {
      container.innerHTML = loadingState(t('collectingData'), { skeleton: true });
      host.renderFingerprint = '';
      return;
    }

    const layout = host.settings.layout;
    host.settings.focusIndex = Math.min(host.settings.focusIndex, cards.length - 1);
    const fingerprint = host.layoutFingerprint();

    if (fingerprint === host.renderFingerprint && host.updateValuesInPlace(cards)) {
      return;
    }

    host.renderFingerprint = fingerprint;
    container.classList.toggle('dashboard-grid', layout === 'grid' || layout === 'dashboard');
    const body = SINGLE_PANEL_LAYOUTS.has(layout)
      ? host.renderSinglePanel(cards, layout)
      : layout === 'split' ? host.renderSplit(cards)
      : layout === 'ticker' ? host.renderTicker(cards)
      : cards.map(card => host.cardHtml(card)).join('');
    container.innerHTML = `${body}<p class="monitor-correlation-tip" data-correlation-tip aria-live="polite">${escapeHtml(host.correlationTip ?? '')}</p>`;
  }

