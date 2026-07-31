// Keyboard navigation + in-place DOM updates for the live monitor panel.
import { SINGLE_PANEL_LAYOUTS } from './gui-monitor-parse.js';
import type { MonitorCard, MonitorLayoutId } from './gui-monitor-parse.js';

export interface MonitorInteractionHost {
  settings: {
    layout: MonitorLayoutId | string;
    focusIndex: number;
  };
  renderFingerprint: string;
  save(): void;
  render(): void;
  buildCards(): readonly MonitorCard[];
  chips(cards: readonly MonitorCard[]): string;
  updateTopProcessesCard(article: Element): boolean;
}

const ARROW_DELTA: Record<string, number> = {
  ArrowRight: 1,
  ArrowLeft: -1,
  j: 1,
  k: -1,
};

function resolveFocusIndex(key: string, current: number, length: number): number | null {
  if (length <= 0) return null;
  let next: number | null = null;
  const delta = ARROW_DELTA[key];
  if (delta !== undefined && length > 1) next = (current + delta + length) % length;
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = length - 1;
  else if (key >= '1' && key <= '9') {
    const index = Number(key) - 1;
    if (index < length) next = index;
  }
  return next;
}

export function handleMonitorKeydown(host: MonitorInteractionHost, event: KeyboardEvent): void {
  if (!(event.target instanceof Element)) return;
  const content = document.getElementById('monitor-content');
  if (!content || !SINGLE_PANEL_LAYOUTS.has(host.settings.layout as MonitorLayoutId)) return;

  const cards = host.buildCards();
  const nextIndex = resolveFocusIndex(event.key, host.settings.focusIndex, cards.length);
  if (nextIndex === null) return;
  event.preventDefault();
  host.settings.focusIndex = nextIndex;
  host.save();
  host.renderFingerprint = '';
  host.render();
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    content.querySelector<HTMLElement>('[data-panel-index].active, [data-panel-index][aria-pressed="true"]')?.focus();
  }
}

export { updateValuesInPlace } from './gui-monitor-interaction-update.js';
