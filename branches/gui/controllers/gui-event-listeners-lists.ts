// Service/process list delegated click handlers.
import { PROCESS_VIEW_IDS, type ProcessViewId } from '../../shared/process-views.js';
import type { EventListenerHost } from './gui-event-listeners.js';

function parseProcessView(value: unknown): ProcessViewId | null {
  return typeof value === 'string'
    ? PROCESS_VIEW_IDS.find((id) => id === value) ?? null
    : null;
}

function onServicesListClick(host: EventListenerHost, e: MouseEvent): void {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const infoIcon = target.closest<HTMLElement>('.info-icon');
  if (infoIcon) {
    e.stopPropagation();
    const serviceItem = infoIcon.closest<HTMLElement>('.service-item');
    if (serviceItem?.dataset.serviceName) host.showServiceDetails(serviceItem.dataset.serviceName);
    return;
  }
  const btn = target.closest<HTMLElement>('.action-btn');
  if (!btn) return;
  const name = btn.dataset.serviceName;
  const action = btn.dataset.action;
  if (name && (action === 'start' || action === 'stop')) host.toggleService(name, action);
}

function onProcessesListClick(host: EventListenerHost, e: MouseEvent): void {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const viewBtn = target.closest<HTMLElement>('[data-process-view]');
  if (viewBtn) {
    const view = parseProcessView(viewBtn.dataset.processView);
    if (view) host.setProcessView(view);
    return;
  }
  const btn = target.closest<HTMLElement>('.action-btn');
  const pid = Number(btn?.dataset.pid);
  if (Number.isSafeInteger(pid) && pid > 0) host.killProcessById(pid);
}

function onProcessModesClick(host: EventListenerHost, e: MouseEvent): void {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const viewBtn = target.closest<HTMLElement>('[data-process-view]');
  const view = parseProcessView(viewBtn?.dataset.processView);
  if (view) host.setProcessView(view);
}

export function bindSearchAndListListeners(host: EventListenerHost, signal: AbortSignal): void {
  document.getElementById('service-search')?.addEventListener('input',
    (e) => {
      if (e.target instanceof HTMLInputElement) host.debouncedServiceSearch(e.target.value);
    },
    { signal });
  document.getElementById('process-search')?.addEventListener('input',
    (e) => {
      if (e.target instanceof HTMLInputElement) host.debouncedProcessSearch(e.target.value);
    },
    { signal });

  document.getElementById('services-list')?.addEventListener('click', (e) => {
    onServicesListClick(host, e);
  }, { signal });
  document.getElementById('processes-list')?.addEventListener('click', (e) => {
    onProcessesListClick(host, e);
  }, { signal });
  document.getElementById('process-modes')?.addEventListener('click', (e) => {
    onProcessModesClick(host, e);
  }, { signal });
}
