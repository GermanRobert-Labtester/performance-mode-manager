// Facade for AI agent audit & testing framework.

import sessionBoundary from './session-boundary.js';
import { analyzeFiles } from './static-analysis-gate.js';
import { runPropertyBatch } from './property-test-harness.js';
import { compareGolden, GOLDEN_FIXTURES } from './golden-snapshots.js';
import { runBenchmarkSuite, compareBenchmark } from './benchmark-gate.js';
import { fuzzParser } from './fuzz-harness.js';
import privilegeAudit from './privilege-audit-trail.js';
import InvariantMonitor from './invariant-monitor.js';
import { generateBugReport } from './bug-report-generator.js';

export class AgentAuditService {
  constructor() {
    this.invariants = new InvariantMonitor({
      onViolation: hits => {
        for (const h of hits) this.#logCritical(h);
      },
    });
    this.baselines = {};
  }

  async startAgentSession(meta) {
    return sessionBoundary.startSession(meta);
  }

  async endAgentSession(id) {
    return sessionBoundary.endSession(id);
  }

  async lintChangedFiles(files, opts) {
    return analyzeFiles(files, opts);
  }

  runProperties(iterations) {
    return runPropertyBatch(iterations);
  }

  checkGolden(name, actual) {
    const expected = GOLDEN_FIXTURES[name];
    return expected ? compareGolden(actual, expected) : { match: false, diff: 'unknown fixture' };
  }

  async benchmark(harness) {
    const results = await runBenchmarkSuite(harness);
    const regressions = [];
    for (const [key, current] of Object.entries(results)) {
      const cmp = compareBenchmark(current, this.baselines[key]);
      if (cmp.regression) regressions.push({ key, ...cmp });
    }
    return { results, regressions };
  }

  setBaseline(key, value) {
    this.baselines[key] = value;
  }

  async fuzz(name, parser, opts) {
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

  async logPrivilegedCall(entry) {
    return privilegeAudit.record(entry);
  }

  startInvariantMonitor() {
    this.invariants.start();
  }

  stopInvariantMonitor() {
    this.invariants.stop();
  }

  async reportRegression(details) {
    return generateBugReport(details);
  }

  #logCritical(hit) {
    process.stderr.write(`[CRITICAL INVARIANT] ${hit.message}\n`);
  }
}

export default new AgentAuditService();