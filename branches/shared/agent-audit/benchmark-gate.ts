// Typed micro-benchmark regression gate.

export interface BenchmarkResult { readonly ms: number; readonly perOp: number; readonly iterations: number }
export interface BenchmarkHarness {
  readonly parseSysctl?: (text: string) => unknown | Promise<unknown>;
  readonly psiPoll?: () => unknown | Promise<unknown>;
  readonly actionLogInsert?: (entry: { readonly actionType: string }) => unknown | Promise<unknown>;
}

export async function timeFn(fn: () => unknown | Promise<unknown>, { iterations = 100 }: { readonly iterations?: number } = {}): Promise<BenchmarkResult> {
  const start = performance.now();
  for (let i = 0; i < iterations; i += 1) await fn();
  const elapsed = performance.now() - start;
  return { ms: elapsed, perOp: elapsed / iterations, iterations };
}

export function compareBenchmark(
  current: BenchmarkResult,
  baseline: BenchmarkResult | null | undefined,
  { regressionThresholdPct = 20 }: { readonly regressionThresholdPct?: number } = {},
) {
  if (!baseline?.perOp) return { regression: false, reason: 'no baseline' };
  const pct = ((current.perOp - baseline.perOp) / baseline.perOp) * 100;
  return {
    regression: pct > regressionThresholdPct,
    deltaPct: pct,
    current: current.perOp,
    baseline: baseline.perOp,
  };
}

export async function runBenchmarkSuite(harness: BenchmarkHarness = {}): Promise<Record<string, BenchmarkResult>> {
  const results: Record<string, BenchmarkResult> = {};
  const parseSysctl = harness.parseSysctl;
  if (parseSysctl) {
    results.sysctlParse = await timeFn(() => parseSysctl('vm.swappiness = 60\n'), { iterations: 1000 });
  }
  const psiPoll = harness.psiPoll;
  if (psiPoll) {
    results.psiPoll = await timeFn(() => psiPoll(), { iterations: 100 });
  }
  const actionLogInsert = harness.actionLogInsert;
  if (actionLogInsert) {
    results.actionLogInsert = await timeFn(() => actionLogInsert({ actionType: 'test' }), { iterations: 50 });
  }
  return results;
}

export default { timeFn, compareBenchmark, runBenchmarkSuite };
