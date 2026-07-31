import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mean,
  stddev,
  confidenceInterval,
  scoreConfidence,
  coefficientOfVariation,
} from '../branches/shared/benchmarking/statistics.js';
import { runCpuMicrobench } from '../branches/shared/benchmarking/cpu-microbench.js';
import { runMemoryBandwidthTest } from '../branches/shared/benchmarking/memory-bandwidth.js';
import { parseFioJson } from '../branches/shared/benchmarking/storage-fio.js';
import {
  parsePingStats,
  parseDefaultGateway,
} from '../branches/shared/benchmarking/network-latency.js';
import {
  buildAbSchedule,
  runProfileAbComparison,
} from '../branches/shared/benchmarking/profile-ab-runner.js';
import { computeOptimizationVerdict, VERDICTS } from '../branches/shared/benchmarking/verdict-engine.js';
import { runThermalSoak } from '../branches/shared/benchmarking/thermal-soak.js';
import { computeCompositeScore, BenchmarkSuiteService } from '../branches/shared/benchmarking/benchmark-suite-service.js';
import {
  createBenchmarkSession,
  closeBenchmarkSession,
  interpretBenchmarkSession,
} from '../branches/shared/optimization-loop/benchmark-session.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('statistics computes confidence and detects distinguishable deltas', () => {
  const ci = confidenceInterval([100, 102, 101], [110, 112, 111]);
  assert.equal(ci.distinguishable, true);
  assert.ok((ci.delta ?? 0) > 0);
  const noisy = scoreConfidence([100, 130, 90], [101, 99, 102]);
  assert.equal(noisy.tooSmallToDetect, true);
});

test('CPU microbench runs all workload types', () => {
  const result = runCpuMicrobench({ durationMs: 50 });
  assert.equal(result.available, true);
  assert.ok((result.workloads.integer?.ops ?? 0) > 0);
  assert.ok((result.workloads.float?.ops ?? 0) > 0);
  assert.ok((result.workloads.compression?.ops ?? 0) > 0);
  assert.ok((result.workloads.hashing?.ops ?? 0) > 0);
  assert.ok((result.compositeOpsPerSec ?? 0) > 0);
});

test('memory bandwidth reports throughput and latency', () => {
  const bw = runMemoryBandwidthTest({ sizeMb: 4, iterations: 2 });
  assert.equal(bw.available, true);
  assert.ok((bw.throughput.mibPerSec ?? 0) > 0);
  assert.ok((bw.latency.p50Us ?? 0) > 0);
});

test('parseFioJson extracts read/write bandwidth', () => {
  const sample = JSON.stringify({
    jobs: [{
      read: { iops: 1000, bw: 65536, lat_ns: { mean: 50000 } },
      write: { iops: 800, bw: 32768, lat_ns: { mean: 80000 } },
    }],
  });
  const parsed = parseFioJson(sample);
  assert.ok(parsed);
  assert.equal(parsed.readIops, 1000);
  assert.equal(parsed.writeBwKb, 32768);
});

test('parsePingStats and gateway parsing', () => {
  const stats = parsePingStats('64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=12.3 ms\n---\n4 packets transmitted, 4 received, 0% packet loss\nrtt min/avg/max/mdev = 11.1/12.3/13.4/0.5 ms');
  assert.equal(stats.avgMs, 12.3);
  const gw = parseDefaultGateway('Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\nwlp3s0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\n');
  assert.equal(gw, '192.168.1.1');
});

test('profile A/B schedule alternates profiles', () => {
  const schedule = buildAbSchedule(['balanced', 'performance'], 2);
  assert.equal(schedule.length, 4);
  assert.equal(schedule[0].profile, 'balanced');
  assert.equal(schedule[1].profile, 'performance');
});

test('profile A/B runner picks winner with mocked benchmarks', async () => {
  let n = 0;
  const result = await runProfileAbComparison({
    profiles: ['a', 'b'],
    runsPerProfile: 2,
    settleMs: 0,
    sleepFn: async () => {},
    runBenchmarkFn: async ({ profile }) => {
      n += 1;
      return { score: profile === 'b' ? 200 + n : 100 + n, compositeScore: profile === 'b' ? 200 + n : 100 + n };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.winner, 'b');
});

test('verdict engine classifies improved, hotter, and less efficient', () => {
  assert.ok(VERDICTS.includes('improved'));
  const improved = computeOptimizationVerdict({
    performanceDeltaPct: 12,
    confidence: { ci: { distinguishable: true }, unstable: false },
  });
  assert.equal(improved.verdict, 'improved');
  const hotter = computeOptimizationVerdict({
    performanceDeltaPct: 1,
    thermalDeltaC: 8,
    confidence: { ci: { distinguishable: false }, unstable: false },
  });
  assert.equal(hotter.verdict, 'hotter');
  const worse = computeOptimizationVerdict({
    performanceDeltaPct: -10,
    confidence: { ci: { distinguishable: true }, unstable: false },
  });
  assert.equal(worse.verdict, 'less_efficient');
});

test('compareBenchmarkSessions maps less_efficient to regressed in session flow', () => {
  const session = createBenchmarkSession({ baseline: { opsPerSec: 1000 } });
  const closed = closeBenchmarkSession(session, { opsPerSec: 850 });
  assert.equal(closed.comparison.regressed, true);
  const verdict = interpretBenchmarkSession(closed.session);
  assert.equal(verdict.verdict, 'regressed');
});

test('thermal soak returns initial and post-soak scores', async () => {
  const result = await runThermalSoak({
    soakDurationMs: 30,
    microbenchDurationMs: 20,
    settleMs: 0,
    sleepFn: async () => {},
  });
  assert.equal(result.available, true);
  assert.ok((result.initialScore ?? 0) > 0);
  assert.ok((result.postScore ?? 0) > 0);
});

test('benchmark suite service quick run persists to temp history', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pmm-bench-test-'));
  const historyFile = join(dir, 'history.json');
  const service = new BenchmarkSuiteService({
    historyFile,
    runners: {
      storage: async () => ({ available: false }),
      network: async () => ({ available: false, meanLatencyMs: 10 }),
      compilation: async () => ({ available: false }),
      appLaunch: async () => ({ available: true, score: 1, coldMs: 1, warmMs: 1 }),
    },
  });
  const run = await service.runQuickSuite('test-quick');
  assert.ok((run.compositeScore ?? 0) > 0);
  assert.ok(run.suite.cpu?.available);
  const history = await service.loadHistory();
  assert.equal(history.length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('computeCompositeScore weights available metrics', () => {
  const score = computeCompositeScore({
    cpu: { compositeOpsPerSec: 10000 },
    memory: { throughput: { mibPerSec: 5000 } },
    stressNg: { opsPerSec: 40000 },
  });
  assert.ok((score ?? 0) > 0);
});

test('coefficientOfVariation handles spread', () => {
  const cv = coefficientOfVariation([10, 12, 11, 13]);
  assert.ok(cv !== null && cv > 0 && cv < 30);
  assert.equal(mean([1, 2, 3]), 2);
  assert.ok((stddev([1, 2, 3]) ?? 0) > 0);
});
