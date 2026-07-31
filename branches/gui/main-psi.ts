// PSI trigger event wiring for the Electron main process.
import type { BrowserWindow } from 'electron';
import { asRecord } from './main-window.js';
import { asPsiRemediationAction } from '../shared/ipc-validate.js';
import { warn as logWarn } from '../shared/log.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import psiTuning from '../shared/tuning/psi-tuning-service.js';

function extractTriggerFields(payload: unknown): {
  readonly trigger: Record<string, unknown> | null;
  readonly system: Record<string, unknown> | null;
  readonly resource: unknown;
  readonly metric: unknown;
  readonly thresholdPct: unknown;
  readonly actionValue: unknown;
  readonly at: unknown;
  readonly triggerId: unknown;
} {
  const payloadRecord = asRecord(payload);
  const trigger = asRecord(payloadRecord ? Reflect.get(payloadRecord, 'trigger') : null);
  const system = asRecord(payloadRecord ? Reflect.get(payloadRecord, 'system') : null);
  return {
    trigger: trigger as Record<string, unknown> | null,
    system: system as Record<string, unknown> | null,
    resource: trigger ? Reflect.get(trigger, 'resource') : null,
    metric: trigger ? Reflect.get(trigger, 'metric') : null,
    thresholdPct: trigger ? Reflect.get(trigger, 'thresholdPct') : null,
    actionValue: trigger ? Reflect.get(trigger, 'action') : null,
    at: payloadRecord ? Reflect.get(payloadRecord, 'at') : null,
    triggerId: trigger ? Reflect.get(trigger, 'id') : null,
  };
}

function logPsiTrigger(
  resource: unknown,
  metric: unknown,
  thresholdPct: unknown,
  system: Record<string, unknown> | null,
): void {
  const msg = `PSI ${String(resource ?? 'unknown')} ${String(metric ?? 'unknown')} ≥${String(thresholdPct ?? '?')}%`;
  const resourceStats = typeof resource === 'string' && system
    ? asRecord(Reflect.get(system, resource))
    : null;
  const some = asRecord(resourceStats ? Reflect.get(resourceStats, 'some') : null);
  logWarn(msg, some ? Reflect.get(some, 'avg10') : undefined);
}

function notifyRenderer(
  getMainWindow: () => BrowserWindow | null,
  fields: { triggerId: unknown; resource: unknown; actionValue: unknown; at: unknown },
): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('psi-trigger-fired', {
    triggerId: fields.triggerId,
    resource: fields.resource,
    action: fields.actionValue,
    at: fields.at,
  });
}

function dispatchPsiRemediation(actionValue: unknown): void {
  if (!actionValue || actionValue === 'notify' || actionValue === 'snapshot') return;
  const action = asPsiRemediationAction(actionValue);
  if (!action) return;
  const needsAuth = action === 'drop_caches' || action === 'zram_compact';
  psiTuning.applyRemediation(action, needsAuth ? sensitiveAuth : null)
    .catch(err => logWarn('PSI auto-remediation failed:', err));
}

export function wirePsiTrigger(options: {
  readonly psiTrigger: { on(event: string, handler: (payload: unknown) => void): void };
  readonly getMainWindow: () => BrowserWindow | null;
}): void {
  const { psiTrigger, getMainWindow } = options;
  psiTrigger.on('trigger', (payload: unknown) => {
    const fields = extractTriggerFields(payload);
    logPsiTrigger(fields.resource, fields.metric, fields.thresholdPct, fields.system);
    notifyRenderer(getMainWindow, fields);
    dispatchPsiRemediation(fields.actionValue);
  });
}
