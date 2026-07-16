export function detectWritebackCorrelation(samples = []) {
  const pairs = samples.filter(s => Number.isFinite(s?.dirtyKb) && Number.isFinite(s?.ioPsi));
  if (pairs.length < 3) return { correlated: false, reason: 'Need at least three samples.' };
  const mean = key => pairs.reduce((sum, row) => sum + row[key], 0) / pairs.length;
  const md = mean('dirtyKb'); const mp = mean('ioPsi');
  const numerator = pairs.reduce((sum, row) => sum + (row.dirtyKb - md) * (row.ioPsi - mp), 0);
  const denom = Math.sqrt(pairs.reduce((sum, row) => sum + (row.dirtyKb - md) ** 2, 0) * pairs.reduce((sum, row) => sum + (row.ioPsi - mp) ** 2, 0));
  const correlation = denom ? numerator / denom : 0;
  return { correlated: correlation >= 0.7, correlation, recommendation: correlation >= 0.7 ? { dirtyRatio: 10, dirtyBackgroundRatio: 5, reason: 'Dirty-page growth tracks I/O stalls; smaller thresholds smooth writeback.' } : null };
}
