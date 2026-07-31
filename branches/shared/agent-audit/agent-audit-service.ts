// Typed facade for AI agent audit & testing framework.

import sessionBoundary from './session-boundary.js';
import { analyzeFiles } from './static-analysis-gate.js';
import { runPropertyBatch } from './property-test-harness.js';
import { compareGolden, GOLDEN_FIXTURES } from './golden-snapshots.js';
import { runBenchmarkSuite, compareBenchmark } from './benchmark-gate.js';
import { fuzzParser } from './fuzz-harness.js';
import privilegeAudit from './privilege-audit-trail.js';
import InvariantMonitor from './invariant-monitor.js';
import { generateBugReport } from './bug-report-generator.js';
import type { BenchmarkHarness, BenchmarkResult } from './benchmark-gate.js';
import type { AgentInvariantViolation } from './invariant-monitor.js';
import type { ChainAuditEntry } from './privilege-audit-trail.js';

export class AgentAuditService {
  readonly invariants: InvariantMonitor;
  readonly baselines: Record<string, BenchmarkResult>;

  constructor() {
    this.invariants = new InvariantMonitor({
      onViolation: hits => {
        for (const h of hits) this.#logCritical(h);
      },
    });
    this.baselines = {};
  }

  async startAgentSession(meta: Parameters<typeof sessionBoundary.startSession>[0]) {
    return sessionBoundary.startSession(meta);
  }

  async endAgentSession(id: string) {
    return sessionBoundary.endSession(id);
  }

  async lintChangedFiles(files: readonly string[], opts: Parameters<typeof analyzeFiles>[1] = {}) {
    return analyzeFiles(files, opts);
  }

  runProperties(iterations: number) {
    return runPropertyBatch(iterations);
  }

  checkGolden(name: keyof typeof GOLDEN_FIXTURES, actual: unknown) {
    const expected = GOLDEN_FIXTURES[name];
    return expected ? compareGolden(actual, expected) : { match: false, diff: 'unknown fixture' };
  }

  async benchmark(harness: BenchmarkHarness) {
    const results = await runBenchmarkSuite(harness);
    const regressions = [];
    for (const [key, current] of Object.entries(results)) {
      const cmp = compareBenchmark(current, this.baselines[key]);
      if (cmp.regression) regressions.push({ key, ...cmp });
    }
    return { results, regressions };
  }

  setBaseline(key: string, value: BenchmarkResult): void {
    this.baselines[key] = value;
  }

  async fuzz(
    name: string,
    parser: (input: string) => unknown,
    opts: Parameters<typeof fuzzParser>[1] = {},
  ) {
    const result = await fuzzParser(parser, opts);
    if (!result.passed) {
      await generateBugReport({
        testName: `fuzz:${name}`,
        input: result.failures[0]?.input,
        error: { message: result.failures[0]?.error },
      });
    }
    return result;
  }

  async logPrivilegedCall(entry: Parameters<typeof privilegeAudit.record>[0]): Promise<ChainAuditEntry> {
    return privilegeAudit.record(entry);
  }

  startInvariantMonitor(): void {
    this.invariants.start();
  }

  stopInvariantMonitor(): void {
    this.invariants.stop();
  }

  async reportRegression(details: Parameters<typeof generateBugReport>[0]) {
    return generateBugReport(details);
  }

  #logCritical(hit: AgentInvariantViolation): void {
    process.stderr.write(`[CRITICAL INVARIANT] ${hit.message}\n`);
  }
}

export default new AgentAuditService();
