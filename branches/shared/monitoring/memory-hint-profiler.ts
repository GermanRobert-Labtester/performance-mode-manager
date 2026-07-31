// Read-only per-process memory-hint analysis.
export interface SmapsRollupSummary {
  rssKb: number | null;
  anonHugeKb: number;
  thpRatio: number | null;
}

export type IoPattern = 'unknown' | 'sequential' | 'random';

export function parseSmapsRollup(text: unknown): SmapsRollupSummary {
  const value = (key: string): number => Number.parseInt(
    new RegExp(`^${key}:\\s*(\\d+)`, 'm').exec(String(text ?? ''))?.[1] ?? '',
    10,
  );
  const rssKb = value('Rss'); const anonHugeKb = value('AnonHugePages');
  return { rssKb: Number.isFinite(rssKb) ? rssKb : null, anonHugeKb: Number.isFinite(anonHugeKb) ? anonHugeKb : 0, thpRatio: Number.isFinite(rssKb) && rssKb > 0 ? anonHugeKb / rssKb : null };
}

export function recommendMemoryHints({
  thpRatio,
  ioPattern = 'unknown',
}: {
  thpRatio?: number | null;
  ioPattern?: IoPattern;
} = {}): string[] {
  const hints: string[] = [];
  if (typeof thpRatio === 'number' && Number.isFinite(thpRatio)) hints.push(thpRatio > 0.2 ? 'THP is materially backing this process; retain madvise/always only if latency remains stable.' : 'Little anonymous memory is THP-backed; investigate allocation size and fragmentation before changing global THP.');
  if (ioPattern === 'sequential') hints.push('Use POSIX_FADV_SEQUENTIAL for streaming reads so the kernel can increase read-ahead.');
  if (ioPattern === 'random') hints.push('Use POSIX_FADV_RANDOM for random access to avoid wasteful read-ahead.');
  return hints;
}
