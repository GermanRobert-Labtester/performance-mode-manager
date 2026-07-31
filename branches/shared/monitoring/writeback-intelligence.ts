export interface WritebackSample {
  dirtyKb: number;
  ioPsi: number;
}

export interface WritebackRecommendation {
  dirtyRatio: number;
  dirtyBackgroundRatio: number;
  reason: string;
}

export type WritebackCorrelationResult =
  | { correlated: false; reason: string }
  | {
    correlated: boolean;
    correlation: number;
    recommendation: WritebackRecommendation | null;
  };

function asWritebackSample(value: unknown): WritebackSample | null {
  if (typeof value !== 'object' || value === null) return null;
  const dirtyKb = Reflect.get(value, 'dirtyKb');
  const ioPsi = Reflect.get(value, 'ioPsi');
  return typeof dirtyKb === 'number'
    && Number.isFinite(dirtyKb)
    && typeof ioPsi === 'number'
    && Number.isFinite(ioPsi)
    ? { dirtyKb, ioPsi }
    : null;
}

export function detectWritebackCorrelation(
  samples: readonly unknown[] = [],
): WritebackCorrelationResult {
  const pairs = samples.flatMap((sample) => {
    const parsed = asWritebackSample(sample);
    return parsed ? [parsed] : [];
  });
  if (pairs.length < 3) return { correlated: false, reason: 'Need at least three samples.' };
  const mean = (key: keyof WritebackSample): number => (
    pairs.reduce((sum, row) => sum + row[key], 0) / pairs.length
  );
  const md = mean('dirtyKb'); const mp = mean('ioPsi');
  const numerator = pairs.reduce((sum, row) => sum + (row.dirtyKb - md) * (row.ioPsi - mp), 0);
  const denom = Math.sqrt(pairs.reduce((sum, row) => sum + (row.dirtyKb - md) ** 2, 0) * pairs.reduce((sum, row) => sum + (row.ioPsi - mp) ** 2, 0));
  const correlation = denom ? numerator / denom : 0;
  return { correlated: correlation >= 0.7, correlation, recommendation: correlation >= 0.7 ? { dirtyRatio: 10, dirtyBackgroundRatio: 5, reason: 'Dirty-page growth tracks I/O stalls; smaller thresholds smooth writeback.' } : null };
}
