// Composable health scorers for linux-v3 synthesis.

const DEFAULT_WEIGHTS = Object.freeze({
  ok: 1.0,
  info: 0.95,
  warning: 0.55,
  error: 0.15,
  unavailable: 0.35,
});

export function scoreFeatureStatus(status, weights = DEFAULT_WEIGHTS) {
  return weights[status] ?? 0.5;
}

/**
 * @param {Array<{ id?: string|number, status: string, weight?: number, label?: string }>} items
 */
export function aggregateHealth(items = [], { weights = DEFAULT_WEIGHTS } = {}) {
  if (!items.length) {
    return { score: 0, level: 'unknown', items: [], drivers: [] };
  }
  let weighted = 0;
  let totalWeight = 0;
  const drivers = [];
  for (const item of items) {
    const w = Number.isFinite(item.weight) ? item.weight : 1;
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

export function composeScorers(...scorers) {
  return (input = {}) => {
    const parts = scorers.map(fn => fn(input)).filter(Boolean);
    const items = parts.flatMap(p => p.items ?? []);
    const agg = aggregateHealth(items);
    return { ...agg, parts };
  };
}

export function scorerFromFeatures(features = {}, { weightFor = () => 1 } = {}) {
  const items = Object.entries(features).map(([id, feat]) => ({
    id: Number.parseInt(id, 10),
    status: feat?.status ?? 'unavailable',
    label: feat?.narrative ?? `feature-${id}`,
    weight: weightFor(id, feat),
  }));
  return aggregateHealth(items);
}

export function mergeScores(...scores) {
  const items = scores.flatMap(s => s.items ?? []);
  return aggregateHealth(items);
}