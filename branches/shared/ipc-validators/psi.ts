export const PSI_RESOURCE_SET = new Set(['cpu', 'memory', 'io']);

export const PSI_METRIC_SET = new Set(['some', 'full']);

export const PSI_TRIGGER_ACTIONS = new Set([
  'notify',
  'snapshot',
  'renice_background',
  'ionice_idle',
  'drop_caches',
  'zram_compact',
  'oomd_kill',
]);

export interface PsiTrigger {
  id: string;
  resource: string;
  metric: string;
  thresholdPct: number;
  windowLabel: 'avg10';
  action: string;
  cooldownSec: number;
  enabled: boolean;
}

export function asPsiTrigger(value: unknown): PsiTrigger | null {
  if (!isJsonObject(value)) return null;
  const id =
    typeof value.id === 'string' && value.id.length <= 64 && /^[a-z0-9_-]+$/i.test(value.id)
      ? value.id
      : null;
  const resource =
    typeof value.resource === 'string' && PSI_RESOURCE_SET.has(value.resource)
      ? value.resource
      : null;
  const metric =
    typeof value.metric === 'string' && PSI_METRIC_SET.has(value.metric) ? value.metric : null;
  const thresholdPct = Number(value.thresholdPct);
  const missingFields = !id || !resource || !metric;
  const badThreshold =
    !Number.isFinite(thresholdPct) ||
    thresholdPct <= 0 ||
    thresholdPct > 100;
  if (missingFields || badThreshold) {
    return null;
  }
  const action =
    typeof value.action === 'string' && PSI_TRIGGER_ACTIONS.has(value.action)
      ? value.action
      : 'notify';
  const cooldownSec = Number.isFinite(Number(value.cooldownSec))
    ? Math.min(3600, Math.max(30, Math.trunc(Number(value.cooldownSec))))
    : 60;
  return {
    id,
    resource,
    metric,
    thresholdPct,
    windowLabel: 'avg10',
    action,
    cooldownSec,
    enabled: value.enabled !== false,
  };
}

export function asPsiTriggers(value: unknown): PsiTrigger[] | null {
  if (!Array.isArray(value) || value.length > 24) return null;
  const triggers = [];
  for (const item of value) {
    const trigger = asPsiTrigger(item);
    if (!trigger) return null;
    triggers.push(trigger);
  }
  return triggers;
}

export function asPsiRemediationAction(value: unknown): string | null {
  if (typeof value !== 'string' || !PSI_TRIGGER_ACTIONS.has(value)) return null;
  if (value === 'notify' || value === 'snapshot') return null;
  return value;
}
import { isJsonObject } from '../safe-json.js';
