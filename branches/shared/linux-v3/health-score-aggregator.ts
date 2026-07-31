// Composable health scorers for linux-v3 synthesis.

const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
  ok: 1.0,
  info: 0.95,
  warning: 0.55,
  error: 0.15,
  unavailable: 0.35,
});

export function scoreFeatureStatus(status: unknown, weights: Readonly<Record<string, number>> = DEFAULT_WEIGHTS) {
  return weights[String(status ?? '')] ?? 0.5;
}

/**
 * @param {Array<{ id?: string|number, status: string, weight?: number, label?: string }>} items
 */
export interface HealthItem {
  readonly id?: string | number;
  readonly status: string;
  readonly weight?: number;
  readonly label?: string;
}
export interface HealthScore {
  readonly score: number;
  readonly level: string;
  readonly items: readonly HealthItem[];
  readonly drivers: readonly string[];
}

export function aggregateHealth(
  items: readonly HealthItem[] = [],
  { weights = DEFAULT_WEIGHTS }: { readonly weights?: Readonly<Record<string, number>> } = {},
): HealthScore {
  if (!items.length) {
    return { score: 0, level: 'unknown', items: [], drivers: [] };
  }
  let weighted = 0;
  let totalWeight = 0;
  const drivers: string[] = [];
  for (const item of items) {
    const w = typeof item.weight === 'number' && Number.isFinite(item.weight) ? item.weight : 1;
    const s = scoreFeatureStatus(item.status, weights) * 100;
    weighted += s * w;
    totalWeight += w;
    if (item.status === 'error' || item.status === 'warning') {
      drivers.push(item.label ?? String(item.id ?? 'item'));
    }
  }
  const score = totalWeight ? Math.round(weighted / totalWeight) : 0;
  const level = score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'critical';
  return {
    score,
    level,
    items,
    drivers: drivers.slice(0, 12),
  };
}

export function composeScorers(
  ...scorers: ReadonlyArray<(input: unknown) => { readonly items?: readonly HealthItem[] } | null | undefined>
) {
  return (input: unknown = {}) => {
    const parts = scorers
      .map(fn => fn(input))
      .filter((part): part is { readonly items?: readonly HealthItem[] } => part != null);
    const items = parts.flatMap(p => p.items ?? []);
    const agg = aggregateHealth(items);
    return { ...agg, parts };
  };
}

export function scorerFromFeatures(
  features: Readonly<Record<string, { readonly status?: string; readonly narrative?: string }>> = {},
  { weightFor = () => 1 }: { readonly weightFor?: (id: string, feature: { readonly status?: string; readonly narrative?: string }) => number } = {},
) {
  const items: HealthItem[] = Object.entries(features).map(([id, feat]) => ({
    id: Number.parseInt(id, 10),
    status: feat?.status ?? 'unavailable',
    label: feat?.narrative ?? `feature-${id}`,
    weight: weightFor(id, feat),
  }));
  return aggregateHealth(items);
}

export function mergeScores(...scores: readonly HealthScore[]) {
  const items = scores.flatMap(s => s.items ?? []);
  return aggregateHealth(items);
}
