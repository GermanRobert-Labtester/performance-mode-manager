// Tab button + keyboard navigation bindings.
import { forEachSafe } from '../../shared/safe-iter.js';
import type { EventListenerHost } from './gui-event-listeners.js';

function nextTabIndex(event: KeyboardEvent, index: number, length: number): number | null {
  const direction = document.documentElement.dir === 'rtl' ? -1 : 1;
  if (event.key === 'ArrowRight') return (index + direction + length) % length;
  if (event.key === 'ArrowLeft') return (index - direction + length) % length;
  if (event.key === 'Home') return 0;
  if (event.key === 'End') return length - 1;
  return null;
}

function onTabsKeydown(host: EventListenerHost, event: Event): void {
  if (!(event instanceof KeyboardEvent)) return;
  const tabs = [...document.querySelectorAll<HTMLElement>('.tab-btn')];
  if (tabs.length === 0) return;
  const activeElement = document.activeElement;
  const index = activeElement instanceof HTMLElement ? tabs.indexOf(activeElement) : -1;
  if (index < 0) return;
  const next = nextTabIndex(event, index, tabs.length);
  if (next === null || !tabs[next]) return;
  event.preventDefault();
  tabs[next].focus();
  const tab = tabs[next].dataset.tab;
  if (tab) host.switchTab(tab, tabs[next]);
}

export function bindTabs(host: EventListenerHost, signal: AbortSignal): void {
  forEachSafe(document.querySelectorAll<HTMLElement>('.tab-btn'), btn => {
    btn.addEventListener('click', (e) => {
      const current = e.currentTarget;
      if (!(current instanceof HTMLElement)) return;
      const tab = current.dataset.tab;
      if (tab) host.switchTab(tab, current);
    }, { signal });
  }, { label: 'bind-tab-btns' });

  document.querySelector('.tabs')?.addEventListener('keydown', (event) => {
    onTabsKeydown(host, event);
  }, { signal });

  document.getElementById('custom-toggle')?.addEventListener('click', () => {
    host.toggleCustomMode();
  }, { signal });
}
