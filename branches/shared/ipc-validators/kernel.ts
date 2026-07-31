export const SCHEDULER_KEYS = new Set([
  'sched_latency_ns',
  'sched_min_granularity_ns',
  'sched_wakeup_granularity_ns',
  'sched_migration_cost_ns',
  'sched_child_runs_first',
]);

export function asKernelParamCategory(value: unknown): string | null {
  const categories = new Set(['amd', 'gpu', 'io', 'security', 'network', 'general', 'all']);
  if (typeof value !== 'string' || !categories.has(value)) return null;
  return value;
}

export function asSchedulerTunableKey(value: unknown): string | null {
  if (typeof value !== 'string' || !SCHEDULER_KEYS.has(value)) return null;
  return value;
}

export function asSchedulerTunableValue(value: unknown): number | null {
  const n = Number(value);
  // Per-key min/max (including allowing 0 for migration_cost / bool) is enforced
  // in validateSchedulerValue; reject only non-finite and negative here.
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}
