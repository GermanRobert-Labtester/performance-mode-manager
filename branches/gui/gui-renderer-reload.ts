// Active profile + data reload for EnhancedGUI.
import { escapeHtml, updateHtml } from './gui-dom.js';
import { error as logError } from './log.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { recovery } from '../shared/error-recovery.js';
import { forEachSafe } from '../shared/safe-iter.js';
import { parseProcesses, parseServices, textValue } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';
import type { NotificationManager, NotificationOptions, NotificationType } from './notifications.js';
import type { AppState } from './app-state.js';
import type { RendererProcess, RendererService, RendererState } from './renderer-contracts.js';

export type RendererReloadHost = {
  api: RendererApi;
  activeProfileKey: string | null;
  reloadGeneration: number;
  reloadPromise: Promise<void> | null;
  store: AppState<RendererState>;
  services: RendererService[];
  processes: RendererProcess[];
  notifications: NotificationManager;
  customMode: boolean;
  showNotification(message: string, type?: NotificationType, options?: NotificationOptions): number;
  renderServices(): void;
  renderProcesses(): void;
  renderCustomModePicker(): void;
  setActiveProfile(profileKey: string | null): void;
  isStaleReload(generation: number): boolean;
  performReloadData(): Promise<void>;
  reloadData(): Promise<void>;
};

export function setActiveProfile(host: RendererReloadHost, profileKey: string | null): void {
  host.activeProfileKey = profileKey;
  forEachSafe(document.querySelectorAll<HTMLElement>('.profile-btn'), button => {
    const active = button.dataset.profile === profileKey;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }, { label: 'setActiveProfile' });
}

export async function loadActiveProfile(host: RendererReloadHost): Promise<void> {
  try {
    const result = await recovery.run('active-profile', () => host.api.getCurrentProfileKey(), { retries: 1 });
    host.setActiveProfile(textValue(result, 128));
  } catch (error) {
    logError('Could not load active profile:', error);
    host.showNotification(t('activeProfileFailed'), 'error');
  }
}

export function isStaleReload(host: RendererReloadHost, generation: number): boolean {
  return generation !== host.reloadGeneration;
}

export async function reloadData(host: RendererReloadHost): Promise<void> {
  if (host.reloadPromise) return host.reloadPromise;
  host.reloadPromise = host.performReloadData();
  try {
    return await host.reloadPromise;
  } finally {
    host.reloadPromise = null;
  }
}

export async function performReloadData(host: RendererReloadHost): Promise<void> {
  const generation = ++host.reloadGeneration;
  const [servicesResult, processesResult] = await Promise.allSettled([
    recovery.run('services', () => host.api.getServices(), { retries: 2 }),
    recovery.run('processes', () => host.api.getProcesses(), { retries: 2 }),
  ]);
  if (host.isStaleReload(generation)) return;

  host.store.batch(() => {
    if (servicesResult.status === 'fulfilled') host.services = parseServices(servicesResult.value);
    if (processesResult.status === 'fulfilled') host.processes = parseProcesses(processesResult.value);
  });
  if (host.isStaleReload(generation)) return;

  if (servicesResult.status === 'fulfilled') {
    host.notifications.resolveGroup('load-services');
    host.renderServices();
  } else {
    const error = sanitizeErrorMessage(servicesResult.reason);
    const container = document.getElementById('services-list');
    updateHtml(container, `<div class="loading">${escapeHtml(t('failedToLoadServices', { error }))}</div>`);
    host.showNotification(t('failedToLoadServices', { error }), 'error', {
      persistent: true,
      groupKey: 'load-services',
      actions: [{ label: t('retry'), onClick: () => { void host.reloadData(); } }],
    });
  }
  if (host.isStaleReload(generation)) return;

  if (processesResult.status === 'fulfilled') {
    host.notifications.resolveGroup('load-processes');
    host.renderProcesses();
  } else {
    const error = sanitizeErrorMessage(processesResult.reason);
    const container = document.getElementById('processes-list');
    updateHtml(container, `<div class="loading">${escapeHtml(t('failedToLoadProcesses', { error }))}</div>`);
    host.showNotification(t('failedToLoadProcesses', { error }), 'error', {
      persistent: true,
      groupKey: 'load-processes',
      actions: [{ label: t('retry'), onClick: () => { void host.reloadData(); } }],
    });
  }
  if (host.isStaleReload(generation)) return;

  if (host.customMode) host.renderCustomModePicker();
  document.getElementById('services-list')?.setAttribute('aria-busy', 'false');
  document.getElementById('processes-list')?.setAttribute('aria-busy', 'false');
}
