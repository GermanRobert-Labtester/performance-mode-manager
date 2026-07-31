// Loading banner, safe render, action locks, global errors, destroy for EnhancedGUI.
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { mapSafe } from '../shared/safe-iter.js';
import { error as logError } from './log.js';
import { t } from './i18n.js';
import type { NotificationOptions, NotificationType } from './notifications.js';

export type RendererLifecycleHost = {
  showNotification(message: string, type?: NotificationType, options?: NotificationOptions): number;
  safeRender<Result>(label: string, fn: () => Result): Result | undefined;
  renderServices(): void;
  renderProcesses(): void;
  setInitialLoading(isLoading: boolean): void;
  listeners: AbortController;
  tooltipAbort: AbortController | null;
  customAbort: AbortController | null;
  debouncedServiceSearch: { cancel(): void };
  debouncedProcessSearch: { cancel(): void };
  throttledRenderServices?: { cancel?(): void } | null;
  throttledRenderProcesses?: { cancel?(): void } | null;
  store?: { destroy?(): void; get(): { pendingActions: ReadonlySet<string> }; set(patch: { pendingActions: Set<string> }): void };
  pendingActions: ReadonlySet<string>;
  initialLoadGeneration: number;
  monitor: { destroy?(): void };
  diagnostics: { destroy?(): void };
  timeline?: { destroy?(): void } | null;
  power?: { destroy?(): void } | null;
  kernelParams?: { destroy?(): void } | null;
  dependencies?: { destroy?(): void } | null;
  intelligence?: { destroy?(): void } | null;
  governance?: { destroy?(): void } | null;
  amd?: { destroy?(): void } | null;
  firmware?: { destroy?(): void } | null;
  systemd?: { destroy?(): void } | null;
  advanced?: { destroy?(): void } | null;
  codex?: { destroy?(): void } | null;
  linuxDeep?: { destroy?(): void } | null;
  linuxV3?: { destroy?(): void } | null;
  linuxV4?: { destroy?(): void } | null;
  linuxV5?: { destroy?(): void } | null;
  linuxV6?: { destroy?(): void } | null;
  linuxV7?: { destroy?(): void } | null;
  health?: { destroy?(): void } | null;
  stability?: { destroy?(): void } | null;
  memory?: { destroy?(): void } | null;
  security?: { destroy?(): void } | null;
  psi?: { destroy?(): void } | null;
  safety?: { destroy?(): void } | null;
  automation?: { destroy?(): void } | null;
  notifications: { destroy?(): void };
  _safetyHeartbeatTimer: ReturnType<typeof setInterval> | null;
  unsubscribePsiTriggers: (() => void) | null;
  unsubscribeSafetyRecovery: (() => void) | null;
  releaseServiceDetailFocus: (() => void) | null;
};

export function formatErrors(errors: unknown): string {
  const list = Array.isArray(errors) ? errors : [errors];
  return mapSafe(list, error => sanitizeErrorMessage(error), { label: 'formatErrors', skipNull: true })
    .filter(Boolean)
    .join('; ');
}

export function setInitialLoading(isLoading: boolean): void {
  const services = document.getElementById('services-list');
  const processes = document.getElementById('processes-list');
  for (const el of [services, processes]) {
    if (!el) continue;
    el.setAttribute('aria-busy', String(isLoading));
  }
  let banner = document.getElementById('app-loading-banner');
  if (isLoading) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'app-loading-banner';
      banner.className = 'loading app-loading-banner';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      const main = document.getElementById('main-content') || document.body;
      main.prepend(banner);
    }
    banner.textContent = t('loadingApplication');
    banner.hidden = false;
  } else if (banner) {
    banner.hidden = true;
    banner.remove();
  }
}

export function safeRender<Result>(
  host: Pick<RendererLifecycleHost, 'showNotification'>,
  label: string,
  fn: () => Result,
): Result | undefined {
  try {
    return fn();
  } catch (error) {
    logError(`UI render failed (${label}):`, error);
    host.showNotification(t('unexpectedError', { error: sanitizeErrorMessage(error) }), 'error', {
      persistent: true,
      groupKey: `render-error:${label}`,
    });
    return undefined;
  }
}

export function startAction(host: RendererLifecycleHost, key: string): boolean {
  if (host.pendingActions.has(key)) return false;
  host.store?.set({ pendingActions: new Set([...host.pendingActions, key]) });
  return true;
}

export function finishAction(host: RendererLifecycleHost, key: string): void {
  const pendingActions = new Set(host.pendingActions);
  pendingActions.delete(key);
  host.store?.set({ pendingActions });
}

export function setupGlobalErrorHandling(host: RendererLifecycleHost): void {
  const { signal } = host.listeners;
  window.addEventListener('error', event => {
    // Keep the shell alive: report, prevent default where possible, and
    // re-render critical lists so one bad component cannot blank the app.
    event.preventDefault?.();
    const message = event.error?.message || event.message;
    logError('Uncaught renderer error:', event.error ?? event.message);
    host.showNotification(t('unexpectedError', { error: message }), 'error', {
      persistent: true,
      groupKey: `runtime-error:${message}`,
    });
    host.safeRender('services-recovery', () => host.renderServices());
    host.safeRender('processes-recovery', () => host.renderProcesses());
  }, { signal });
  window.addEventListener('unhandledrejection', event => {
    // Prevent Electron from treating this as a fatal renderer crash.
    event.preventDefault();
    const message = event.reason?.message || String(event.reason);
    logError('Unhandled promise rejection:', event.reason);
    host.showNotification(t('unexpectedError', { error: message }), 'error', {
      persistent: true,
      groupKey: `promise-error:${message}`,
    });
  }, { signal });
}

function destroyOptionalViews(host: RendererLifecycleHost): void {
  const views = [
    host.monitor, host.diagnostics, host.timeline, host.power, host.kernelParams,
    host.dependencies, host.intelligence, host.governance, host.amd, host.firmware,
    host.systemd, host.advanced, host.codex, host.linuxDeep, host.linuxV3, host.linuxV4,
    host.linuxV5, host.linuxV6, host.linuxV7, host.health, host.stability, host.memory,
    host.security, host.psi, host.safety, host.automation, host.notifications,
  ];
  for (const view of views) {
    try {
      view?.destroy?.();
    } catch {
      /* best-effort teardown */
    }
  }
}

export function destroyRenderer(host: RendererLifecycleHost): void {
  host.initialLoadGeneration += 1;
  host.setInitialLoading(false);
  host.listeners.abort();
  host.tooltipAbort?.abort();
  host.customAbort?.abort();
  host.debouncedServiceSearch.cancel();
  host.debouncedProcessSearch.cancel();
  host.throttledRenderServices?.cancel?.();
  host.throttledRenderProcesses?.cancel?.();
  host.store?.destroy?.();
  destroyOptionalViews(host);
  if (host._safetyHeartbeatTimer) {
    clearInterval(host._safetyHeartbeatTimer);
    host._safetyHeartbeatTimer = null;
  }
  host.unsubscribePsiTriggers?.();
  host.unsubscribePsiTriggers = null;
  host.unsubscribeSafetyRecovery?.();
  host.unsubscribeSafetyRecovery = null;
  host.releaseServiceDetailFocus?.();
  host.releaseServiceDetailFocus = null;
}
