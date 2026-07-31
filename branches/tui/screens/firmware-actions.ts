// Action handlers for the Firmware screen.
import monitor from '../../shared/monitoring/monitor-service.js';
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import firmwareService from '../../shared/monitoring/firmware-service.js';
import firmwareStaging from '../../shared/tuning/firmware-staging-service.js';
import firmwareValidation from '../../shared/monitoring/firmware-validation-service.js';
import platformService from '../../shared/monitoring/platform-service.js';

async function enableRefresh(host): Promise<void> {
  const auth = await sensitiveAuth.authenticate();
  if (auth.ok) {
    const result = await firmwareService.enableRefreshTimer(sensitiveAuth);
    if (result.success) host.showSuccess('fwupd-refresh.timer enabled');
    else host.showError(result.error || 'Failed');
  }
  await host.delay(1200);
}

async function stageUpdates(host, updates: unknown[]): Promise<void> {
  if (!updates.length) {
    host.showWarning('No updates to stage');
    await host.delay(1200);
    return;
  }
  const extended = await monitor.getExtendedStats();
  const battery = await platformService.getBatteryHealth();
  await firmwareStaging.stageDevices(
    updates,
    { onAc: extended?.battery?.status !== 'Discharging', batteryPercent: battery.supplies?.[0]?.capacityPercent },
  );
  host.showSuccess(`Staged ${updates.length} update(s)`);
  await host.delay(1200);
}

async function setBatteryThreshold(host, answer: string): Promise<void> {
  const { dim, reset } = host.theme;
  const pct = Number.parseInt(answer.slice(1), 10) || Number.parseInt(
    (await host.ask(`${dim}Charge threshold (40-100): ${reset}`)).trim(), 10,
  );
  if (Number.isFinite(pct)) {
    const result = await platformService.setBatteryChargeThreshold(pct);
    if (result.success) {
      const via = 'via' in result && typeof result.via === 'string' ? result.via : 'sysfs';
      host.showSuccess(`Battery threshold set (${via})`);
    } else {
      host.showError(('error' in result && result.error) || 'Failed');
    }
  }
  await host.delay(1200);
}

async function applyUpdate(host, update: { id?: string }): Promise<void> {
  const auth = await sensitiveAuth.authenticate();
  if (auth.ok) {
    const result = await firmwareService.applyFwupdDevice(update.id, sensitiveAuth);
    if (result.success) host.showSuccess('Firmware update started');
    else host.showError(result.error || 'Update failed');
  }
  await host.delay(1200);
}

async function captureBaseline(host, phase: 'pre' | 'post', label: string): Promise<void> {
  await firmwareValidation.captureBaseline(phase);
  host.showSuccess(label);
  await host.delay(1200);
}

type FwHandler = (host, updates: Array<{ id?: string }>) => Promise<void>;

const FIRMWARE_ACTIONS: Record<string, FwHandler> = {
  e: (host) => enableRefresh(host),
  s: (host, updates) => stageUpdates(host, updates),
  p: (host) => captureBaseline(host, 'pre', 'Pre-update baseline captured'),
  o: (host) => captureBaseline(host, 'post', 'Post-update baseline captured'),
};

export async function handleFirmwareAction(
  host,
  answer: string,
  updates: Array<{ id?: string }>,
): Promise<void> {
  if (answer === 'r') return;

  const mapped = FIRMWARE_ACTIONS[answer];
  if (mapped) {
    await mapped(host, updates);
    return;
  }
  if (answer.startsWith('b')) {
    await setBatteryThreshold(host, answer);
    return;
  }
  const upIdx = parseInt(answer, 10) - 1;
  if (updates[upIdx]) await applyUpdate(host, updates[upIdx]);
}
