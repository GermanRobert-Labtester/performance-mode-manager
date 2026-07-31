import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parsePressureFile,
  classifyPsiStall,
  buildSystemPsiSummary,
  evaluateTrigger,
  buildPsiMotdLine,
  buildPsiReportSection,
  computePsiBaseline,
  detectPsiAnomalies,
  recommendTriggerThresholds,
  correlateKernelEvents,
  flatpakAppIdFromPath,
  pickOomdKillCandidate,
  buildTriggerKernelString,
  buildSparklineSeries,
  thresholdPctToKernelTrigger,
  normalizePsiBaseline,
  normalizePsiTrigger,
} from '../branches/shared/monitoring/psi-intelligence.js';

const SAMPLE_PSI = `some avg10=2.50 avg60=1.00 avg300=0.50 total=12345
full avg10=0.80 avg60=0.40 avg300=0.10 total=678`;

test('parsePressureFile parses some and full averages', () => {
  const psi = parsePressureFile(SAMPLE_PSI);
  assert.equal(psi.some?.avg10, 2.5);
  assert.equal(psi.full?.avg60, 0.4);
});

test('classifyPsiStall uses 1% warn and 5% critical thresholds', () => {
  assert.equal(classifyPsiStall(0.5), 'ok');
  assert.equal(classifyPsiStall(2), 'warning');
  assert.equal(classifyPsiStall(6), 'critical');
});

test('buildSystemPsiSummary picks bottleneck resource', () => {
  const cpu = parsePressureFile('some avg10=0.10\nfull avg10=0.00');
  const memory = parsePressureFile('some avg10=4.00\nfull avg10=1.00');
  const io = parsePressureFile('some avg10=0.50\nfull avg10=0.00');
  const summary = buildSystemPsiSummary(cpu, memory, io);
  assert.equal(summary.bottleneck, 'memory');
  assert.equal(summary.memory.level, 'warning');
});

test('evaluateTrigger fires when avg10 exceeds threshold', () => {
  const system = buildSystemPsiSummary(
    parsePressureFile('some avg10=0\nfull avg10=0'),
    parsePressureFile('some avg10=6\nfull avg10=0'),
    parsePressureFile('some avg10=0\nfull avg10=0'),
  );
  assert.equal(evaluateTrigger({ enabled: true, resource: 'memory', metric: 'some', thresholdPct: 5, windowLabel: 'avg10' }, system), true);
  assert.equal(evaluateTrigger({ enabled: false, resource: 'memory', metric: 'some', thresholdPct: 5, windowLabel: 'avg10' }, system), false);
});

test('buildPsiMotdLine formats one-line summary', () => {
  const system = buildSystemPsiSummary(
    parsePressureFile('some avg10=0.1\nfull avg10=0'),
    parsePressureFile('some avg10=4.2\nfull avg10=0'),
    parsePressureFile('some avg10=0\nfull avg10=0'),
  );
  const line = buildPsiMotdLine(system);
  assert.match(line, /Pressure:/);
  assert.match(line, /Mem 4\.2% \[WARN\]/);
});

test('computePsiBaseline and detectPsiAnomalies', () => {
  const samples = Array.from({ length: 40 }, () => ({
    system: {
      memory: { some: { avg10: 0.3 }, full: { avg10: 0.1 } },
      cpu: { some: { avg10: 0.1 }, full: { avg10: 0 } },
      io: { some: { avg10: 0 }, full: { avg10: 0 } },
    },
  }));
  const baseline = computePsiBaseline(samples);
  assert.ok(baseline.metrics.length > 0);
  const current = {
    memory: { some: { avg10: 8 }, full: { avg10: 0.5 } },
    cpu: { some: { avg10: 0.1 }, full: { avg10: 0 } },
    io: { some: { avg10: 0 }, full: { avg10: 0 } },
  };
  const anomalies = detectPsiAnomalies(current, baseline);
  assert.ok(anomalies.some(a => a.resource === 'memory'));
});

test('recommendTriggerThresholds suggests above p99', () => {
  const baseline = computePsiBaseline([
    { system: { memory: { some: { avg10: 0.5 }, full: { avg10: 0.2 } }, cpu: { some: { avg10: 0.1 }, full: { avg10: 0 } }, io: { some: { avg10: 0 }, full: { avg10: 0 } } } },
    { system: { memory: { some: { avg10: 1.2 }, full: { avg10: 0.3 } }, cpu: { some: { avg10: 0.1 }, full: { avg10: 0 } }, io: { some: { avg10: 0 }, full: { avg10: 0 } } } },
  ]);
  const recs = recommendTriggerThresholds(baseline);
  assert.ok(recs.find(r => r.resource === 'memory'));
});

test('correlateKernelEvents matches OOM and hung task lines', () => {
  const events = correlateKernelEvents({
    spikeAt: Date.now(),
    journalLines: [
      { message: 'Out of memory: Killed process 99 (firefox)' },
      { message: 'task kworker blocked for more than 120 seconds' },
    ],
    windowSec: 120,
  });
  assert.ok(events.some(e => e.kind === 'oom'));
  assert.ok(events.some(e => e.kind === 'hung_task'));
});

test('flatpakAppIdFromPath extracts app id', () => {
  const id = flatpakAppIdFromPath('/sys/fs/cgroup/user.slice/app-flatpak-org_mozilla_firefox.scope');
  assert.equal(id, 'org.mozilla.firefox');
});

test('pickOomdKillCandidate skips protected compositor', () => {
  const candidate = pickOomdKillCandidate([
    { pid: 1, name: 'kwin_wayland', memoryMb: 500 },
    { pid: 2, name: 'tracker-miner', memoryMb: 800, cpu: 2 },
  ], []);
  assert.equal(candidate?.pid, 2);
});

test('buildTriggerKernelString formats kernel trigger line', () => {
  assert.equal(buildTriggerKernelString('some', 50000, 1000000), 'some 50000 1000000');
  assert.equal(thresholdPctToKernelTrigger('some', 5, 1000000), 'some 50000 1000000');
  assert.equal(thresholdPctToKernelTrigger('some', 101, 1000000), null);
});

test('buildSparklineSeries reads the persisted history system envelope', () => {
  const history = [
    { at: 1, system: { memory: { some: { avg10: 1.5 } } } },
    { at: 2, system: { memory: { some: { avg10: 2.5 } } } },
  ];
  assert.deepEqual(buildSparklineSeries(history, 'memory'), [1.5, 2.5]);
});

test('buildPsiReportSection includes resource lines', () => {
  const system = buildSystemPsiSummary(
    parsePressureFile(SAMPLE_PSI),
    parsePressureFile(SAMPLE_PSI),
    parsePressureFile('some avg10=0\nfull avg10=0'),
  );
  const md = buildPsiReportSection({ system, history: [], anomalies: [] });
  assert.match(md, /Pressure Stall Information/);
  assert.match(md, /cpu:/);
});

test('PSI persisted boundary normalizers reject malformed records', () => {
  assert.equal(normalizePsiTrigger({
    resource: 'memory', metric: 'some', thresholdPct: 5, action: 'shell', enabled: true,
  }), null);
  assert.equal(normalizePsiTrigger({
    resource: 'memory', metric: 'some', thresholdPct: 101, action: 'notify', enabled: true,
  }), null);
  assert.deepEqual(normalizePsiTrigger({
    id: 'mem', resource: 'memory', metric: 'some', thresholdPct: 5,
    action: 'notify', enabled: false, cooldownSec: 100_000,
  }), {
    id: 'mem', resource: 'memory', metric: 'some', thresholdPct: 5,
    windowLabel: undefined, action: 'notify', cooldownSec: 86_400, enabled: false,
  });
  assert.equal(normalizePsiBaseline({ metrics: [{ resource: 'memory' }] }), null);
});
