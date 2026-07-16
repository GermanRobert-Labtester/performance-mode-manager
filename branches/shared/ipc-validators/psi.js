
export const PSI_RESOURCE_SET = new Set(['cpu', 'memory', 'io']);

export const PSI_METRIC_SET = new Set(['some', 'full']);

export const PSI_TRIGGER_ACTIONS = new Set([
  'notify', 'snapshot', 'renice_background', 'ionice_idle', 'drop_caches', 'zram_compact', 'oomd_kill',
]);

export function asPsiTrigger(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = typeof value.id === 'string' && value.id.length <= 64 && /^[a-z0-9_-]+$/i.test(value.id)
    ? value.id : null;
  const resource = PSI_RESOURCE_SET.has(value.resource) ? value.resource : null;
  const metric = PSI_METRIC_SET.has(value.metric) ? value.metric : null;
  const thresholdPct = Number(value.thresholdPct);
  if (!id || !resource || !metric || !Number.isFinite(thresholdPct) || thresholdPct <= 0 || thresholdPct > 100) {
    return null;
  }
  const action = PSI_TRIGGER_ACTIONS.has(value.action) ? value.action : 'notify';
  const cooldownSec = Number.isFinite(Number(value.cooldownSec))
    ? Math.min(3600, Math.max(10, Math.trunc(Number(value.cooldownSec))))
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

export function asPsiTriggers(value) {
  if (!Array.isArray(value) || value.length > 24) return null;
  const triggers = [];
  for (const item of value) {
    const trigger = asPsiTrigger(item);
    if (!trigger) return null;
    triggers.push(trigger);
  }
  return triggers;
}

export function asPsiRemediationAction(value) {
  if (typeof value !== 'string' || !PSI_TRIGGER_ACTIONS.has(value)) return null;
  if (value === 'notify' || value === 'snapshot') return null;
  return value;
}

