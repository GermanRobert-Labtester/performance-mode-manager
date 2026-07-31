// Initial GUI data load sequence for EnhancedGUI.
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { recovery } from '../shared/error-recovery.js';
import { error as logError, warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { parseProcesses, parseServices } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';
import type { NotificationManager } from './notifications.js';
import type { RendererProcess, RendererService } from './renderer-contracts.js';

export type RendererLoadHost = {
  api: RendererApi;
  initialLoadGeneration: number;
  services: RendererService[];
  processes: RendererProcess[];
  notifications: NotificationManager;
  setInitialLoading(v: boolean): void;
  loadActiveProfile(): Promise<unknown>;
  runInitialLoad(): Promise<void>;
  showNotification(msg: string, type?: string, opts?: unknown): void;
  formatErrors(errors: unknown): string;
  safeRender(label: string, fn: () => void): void;
  renderServices(): void;
  renderProcesses(): void;
};

export async function runInitialLoad(host: RendererLoadHost): Promise<void> {
  const token = ++host.initialLoadGeneration;
  host.setInitialLoading(true);
  try {
    // Critical path first (services + active profile), then processes. This
    // improves first-paint time: the Services tab becomes useful before ps.
    const profilePromise = host.loadActiveProfile();
    const servicesResult = await Promise.allSettled([
      recovery.run('services', () => host.api.getServices(), { retries: 2 }),
    ]);
    if (token !== host.initialLoadGeneration) return;

    const serviceSettled = servicesResult[0] ?? {
      status: 'rejected' as const,
      reason: new Error('Missing services result'),
    };
    if (serviceSettled.status === 'fulfilled' && Array.isArray(serviceSettled.value)) {
      host.services = parseServices(serviceSettled.value);
      host.notifications.resolveGroup('load-services');
      host.safeRender('services', () => host.renderServices());
    }

    const processesResult = await Promise.allSettled([
      recovery.run('processes', () => host.api.getProcesses(), { retries: 2 }),
    ]);
    if (token !== host.initialLoadGeneration) return;
    const processSettled = processesResult[0] ?? {
      status: 'rejected' as const,
      reason: new Error('Missing processes result'),
    };
    if (processSettled.status === 'fulfilled' && Array.isArray(processSettled.value)) {
      host.processes = parseProcesses(processSettled.value);
      host.notifications.resolveGroup('load-processes');
      host.safeRender('processes', () => host.renderProcesses());
    }

    await profilePromise;
    if (token !== host.initialLoadGeneration) return;

    document.getElementById('services-list')?.setAttribute('aria-busy', 'false');
    document.getElementById('processes-list')?.setAttribute('aria-busy', 'false');

    const failures = [serviceSettled, processSettled]
      .filter((result) => result.status === 'rejected')
      .map((result) => (result as PromiseRejectedResult).reason);
    if (failures.length === 0) {
      host.notifications.resolveGroup('initial-load-failed');
      return;
    }

    const message = host.formatErrors(failures);
    logError('Initial GUI load failed:', failures);
    host.showNotification(t('initialLoadFailed', { error: message }), 'error', {
      persistent: true,
      groupKey: 'initial-load-failed',
      actions: [{
        label: t('retry'),
        onClick: () => {
          host.runInitialLoad().catch((err: unknown) => {
            logWarn('Initial load retry failed:', sanitizeErrorMessage(err));
          });
        },
      }],
    });
  } catch (error) {
    if (token !== host.initialLoadGeneration) return;
    logError('Initial GUI load crashed:', error);
    host.showNotification(t('initialLoadFailed', { error: sanitizeErrorMessage(error) }), 'error', {
      persistent: true,
      groupKey: 'initial-load-failed',
      actions: [{
        label: t('retry'),
        onClick: () => {
          host.runInitialLoad().catch((err: unknown) => {
            logWarn('Initial load retry failed:', sanitizeErrorMessage(err));
          });
        },
      }],
    });
  } finally {
    if (token === host.initialLoadGeneration) host.setInitialLoading(false);
  }
}
