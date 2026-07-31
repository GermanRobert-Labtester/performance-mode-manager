// Lifecycle helpers: data load, shutdown, config save, init tail.
import monitor from '../shared/monitoring/monitor-service.js';
import { recovery } from '../shared/error-recovery.js';
import { warn as logWarn } from '../shared/log.js';
import { disableMouse } from './monitor-input.js';
import safetyService from '../shared/safety/safety-service.js';
import profilesAutomationService from '../shared/profiles-automation/profiles-automation-service.js';
import { scheduleDeferredVerificationsOnStartup } from '../shared/verification/startup-deferred.js';
import fs from 'fs/promises';
import { CONFIG_DIR, CONFIG_FILE } from './tui-constants.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

const MAX_ERROR_MESSAGE_LENGTH = 500;
const ALT_SCREEN_EXIT = '\x1b[?1049l';

export function formatFailureMessage(failures: string[], maxLength = MAX_ERROR_MESSAGE_LENGTH): string {
  const joined = failures.join('; ');
  if (joined.length <= maxLength) return joined;
  return `${joined.slice(0, maxLength - 1)}…`;
}

export async function loadData(host: Host): Promise<void> {
  const results = await Promise.allSettled([
    recovery.run('tui-services', () => monitor.getServices(), { retries: 2 }),
    recovery.run('tui-processes', () => monitor.getProcesses(), { retries: 2 }),
    recovery.run('tui-stats', () => monitor.getSystemStats(), { retries: 1, timeoutMs: 4000 }),
  ]);
  if (!Array.isArray(results) || results.length < 3) {
    throw new Error('System data load returned an incomplete result set');
  }
  const [services, processes, stats] = results;
  if (services.status === 'fulfilled' && Array.isArray(services.value)) {
    host.services = services.value;
  }
  if (processes.status === 'fulfilled' && Array.isArray(processes.value)) {
    host.processes = processes.value;
  }
  if (stats.status === 'fulfilled' && stats.value && typeof stats.value === 'object') {
    host.stats = stats.value;
    host.lastStatsError = null;
  } else {
    host.lastStatsError = stats.status === 'rejected'
      ? (stats.reason?.cause?.message || stats.reason?.message || 'Stats unavailable')
      : 'Stats unavailable';
  }

  const criticalFailures = [services, processes]
    .filter(result => result.status === 'rejected')
    .map(result => result.reason?.cause?.message || result.reason?.message || String(result.reason));
  if (criticalFailures.length > 0) {
    throw new Error(formatFailureMessage(criticalFailures));
  }
  if (stats.status === 'rejected') {
    logWarn('Initial stats load failed; continuing with last known sample.', stats.reason);
  }
}

export function shutdown(host: Host): void {
  if (host.hasShutDown) return;
  host.hasShutDown = true;
  safetyService.shutdown();
  profilesAutomationService.shutdown();
  host.running = false;
  if (host.statsTimer) {
    clearInterval(host.statsTimer);
    host.statsTimer = null;
  }
  if (host.liveRedrawTimer) {
    clearInterval(host.liveRedrawTimer);
    host.liveRedrawTimer = null;
  }
  host.statsPollInFlight = false;
  host.detachPaletteHotkey();
  host.rl?.close();
  host.inputQueue = [];
  host.pendingAsk = null;
  if (host.altScreenActive) {
    try {
      process.stdout.write(ALT_SCREEN_EXIT);
    } catch {
      // best-effort cleanup
    }
    host.altScreenActive = false;
  }
  disableMouse();
  console.log(`${host.theme.success}Goodbye!${host.theme.reset}`);
}

export async function saveConfig(host: Host): Promise<void> {
  try {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    const payload = JSON.stringify({
      theme: host.themeKey,
      visualTheme: host.visualThemeKey,
      density: host.density,
      liveRedraw: host.liveRedraw,
      monitorFields: host.monitorFields,
      monitorAutoRedraw: host.monitorAutoRedraw,
      monitorRefreshRateMs: host.monitorRefreshRateMs,
      monitorStyle: host.monitorStyleId,
      monitorPrecision: host.monitorPrecision,
      monitorBold: host.monitorBold,
      monitorUnderline: host.monitorUnderline,
      monitorLayout: host.monitorLayout,
      monitorLegend: host.monitorLegend,
      processView: host.processView,
      screenReaderMode: host.screenReaderMode,
    }, null, 2);
    const tempFile = `${CONFIG_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tempFile, payload, 'utf8');
    await fs.rename(tempFile, CONFIG_FILE);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`${host.theme.error}❌ Config Save Error${host.theme.reset}: ${message}`);
    console.error(`${host.theme.muted}This is not critical - your settings are still active, just not persisted.${host.theme.reset}`);
    try {
      await fs.unlink(`${CONFIG_FILE}.${process.pid}.tmp`);
    } catch {
      // temp may not exist
    }
  }
}

export async function loadSystemOnStartup(host: Host): Promise<void> {
  host.showLoading('Loading system data');
  try {
    await loadData(host);
    host.clearLoading();
    host.showSuccess('System data loaded');
    scheduleDeferredVerificationsOnStartup({
      notify: payload => {
        if (payload.regression) {
          host.showWarning(`Post-reboot verification failed: ${payload.actionId}`);
        }
      },
    });
    const recoveryResult = await safetyService.startup();
    if (recoveryResult?.recovered > 0) {
      host.showWarning(`Recovered ${recoveryResult.recovered} interrupted safety transaction(s)`);
    }
    await profilesAutomationService.startup();
  } catch (error: unknown) {
    host.clearLoading();
    const message = error instanceof Error ? error.message : String(error);
    host.showError(`Failed to load system data: ${message}`);
  }
}
