export interface LinuxFeatureExplanationHit {
  id: number;
  status: string;
  narrative: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function searchableData(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/**
 * Narrow feature collector output before it is searched and returned over IPC.
 * Collector snapshots are still JavaScript during Sweep 4, so their inferred
 * feature values are deliberately treated as unknown here.
 */
export function collectLinuxFeatureHits(
  features: unknown,
  query: string,
  limit: number,
): LinuxFeatureExplanationHit[] {
  if (!isRecord(features)) return [];
  const tokens = query.toLowerCase().split(/\s+/).filter((token) => token.length > 2);
  const hits: LinuxFeatureExplanationHit[] = [];

  for (const [rawId, value] of Object.entries(features)) {
    if (!isRecord(value) || typeof value.narrative !== 'string') continue;
    const id = Number.parseInt(rawId, 10);
    if (!Number.isSafeInteger(id) || id < 0) continue;
    const narrative = value.narrative;
    const blob = `${narrative} ${searchableData(value.data)}`.toLowerCase();
    if (!tokens.some((token) => blob.includes(token))) continue;
    hits.push({
      id,
      status: typeof value.status === 'string' ? value.status : 'unknown',
      narrative,
    });
    if (hits.length >= limit) break;
  }

  return hits;
}
