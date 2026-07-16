// Micro-benchmark regression gate.

export async function timeFn(fn, { iterations = 100 } = {}) {
  const start = performance.now();
  for (let i = 0; i < iterations; i += 1) await fn();
  const elapsed = performance.now() - start;
  return { ms: elapsed, perOp: elapsed / iterations, iterations };
}

export function compareBenchmark(current, baseline, { regressionThresholdPct = 20 } = {}) {
  if (!baseline?.perOp) return { regression: false, reason: 'no baseline' };
  const pct = ((current.perOp - baseline.perOp) / baseline.perOp) * 100;
  return {
    regression: pct > regressionThresholdPct,
    deltaPct: pct,
    current: current.perOp,
    baseline: baseline.perOp,
  };
}

export async function runBenchmarkSuite(harness = {}) {
  const results = {};
  if (harness.parseSysctl) {
    results.sysctlParse = await timeFn(() => harness.parseSysctl('vm.swappiness = 60\n'), { iterations: 1000 });
  }
  if (harness.psiPoll) {
    results.psiPoll = await timeFn(() => harness.psiPoll(), { iterations: 100 });
  }
  if (harness.actionLogInsert) {
    results.actionLogInsert = await timeFn(() => harness.actionLogInsert({ actionType: 'test' }), { iterations: 50 });
  }
  return results;
}

export default { timeFn, compareBenchmark, runBenchmarkSuite };