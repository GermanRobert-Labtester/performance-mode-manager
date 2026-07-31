// Scroll polish handlers extracted from gui-renderer.
export interface ScrollPolishHost {
  listeners: AbortController;
}

function bindTabsHorizontalScroll(tabs: HTMLElement, signal: AbortSignal): void {
  tabs.addEventListener('wheel', (event: WheelEvent) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    tabs.scrollLeft += event.deltaY;
  }, { passive: false, signal });
}

function bindScrollBoundaryGuard(el: HTMLElement, signal: AbortSignal): void {
  el.addEventListener('wheel', (event: WheelEvent) => {
    const node = event.currentTarget;
    if (!(node instanceof HTMLElement)) return;
    const maxScroll = node.scrollHeight - node.clientHeight;
    if (maxScroll <= 0) return;
    const atTop = node.scrollTop <= 0;
    const atBottom = node.scrollTop >= maxScroll - 1;
    if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) return;
  }, { passive: true, signal });
}

export function setupScrollPolish(host: ScrollPolishHost): void {
  const { signal } = host.listeners;
  const tabs = document.querySelector('.tabs');
  if (tabs instanceof HTMLElement) bindTabsHorizontalScroll(tabs, signal);

  for (const selector of ['.content', '.sidebar', '.tab-content.active', '.settings-sections']) {
    const el = selector.startsWith('.') ? document.querySelector(selector) : document.getElementById(selector);
    if (!(el instanceof HTMLElement)) continue;
    bindScrollBoundaryGuard(el, signal);
  }
}
