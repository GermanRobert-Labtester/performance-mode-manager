import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOomScoreDashboard, classifyOomRiskBand, buildOomEventTimeline,
  suggestOomProtectionDropin, adviseOvercommitPolicy, recommendSwappiness,
  parseThpVmstat, computeMinFreeKbytesSafety, parseSlabinfo, parseKsmStats,
} from '../branches/shared/monitoring/memory-management-intelligence.js';
import { auditProcessCapabilities, parseFlatpakPermissions } from '../branches/shared/monitoring/security-extended-intelligence.js';
import { detectVendorFanDaemonConflicts } from '../branches/shared/monitoring/fan-thermal-intelligence.js';
import { verifyResumeKernelParams } from '../branches/shared/monitoring/sleep-state-intelligence.js';
import { buildUnifiedGpuOverview } from '../branches/shared/monitoring/gpu-stack-intelligence.js';
import { parseLsnsOutput, scoreRootlessContainer } from '../branches/shared/monitoring/container-cgroup-intelligence.js';
import { buildClockAccuracyReport } from '../branches/shared/monitoring/time-sync-intelligence.js';
import { detectDisplayServer } from '../branches/shared/monitoring/display-compositor-intelligence.js';
import { adviseBuildParallelism, detectEnvLeaks } from '../branches/shared/monitoring/developer-tooling-intelligence.js';
import { memoryManagementRule } from '../branches/shared/diagnosis/rules/memory-management.js';

test('classifyOomRiskBand maps high scores to critical', () => {
  assert.equal(classifyOomRiskBand(850).id, 'critical');
  assert.equal(classifyOomRiskBand(0).id, 'immune');
  assert.equal(classifyOomRiskBand(-1).id, 'unknown');
});

test('buildOomScoreDashboard ranks by oom_score', () => {
  const dash = buildOomScoreDashboard([
    { pid: 1, comm: 'a', oomScore: '100', oomScoreAdj: '0' },
    { pid: 2, comm: 'b', oomScore: '900', oomScoreAdj: '0' },
  ]);
  assert.equal(dash.topKillCandidates[0].comm, 'b');
});

test('buildOomEventTimeline parses killed process lines', () => {
  const line = 'Killed process 99 (firefox) total-vm:10000kB, anon-rss:5000kB, file-rss:0kB';
  const tl = buildOomEventTimeline([line]);
  assert.equal(tl.total, 1);
  assert.equal(tl.victims[0].comm, 'firefox');
});

test('suggestOomProtectionDropin emits systemd drop-in', () => {
  const w = suggestOomProtectionDropin('nginx', 'immune');
  assert.match(w.contents, /OOMScoreAdjust=-1000/);
});

test('suggestOomProtectionDropin rejects unsafe service names', () => {
  const w = suggestOomProtectionDropin('nginx; reboot', 'immune');
  assert.equal(w.valid, false);
  assert.equal(w.dropinPath, null);
  assert.deepEqual(w.commands, []);
});

test('adviseOvercommitPolicy flags mode 1 as high risk', () => {
  const adv = adviseOvercommitPolicy({ overcommitMemory: 1, ramMb: 8192, swapMb: 4096 });
  assert.equal(adv.risk, 'high');
});

test('recommendSwappiness suggests 180 for zram workload', () => {
  const rec = recommendSwappiness({ current: 60, workload: 'zram' });
  assert.equal(rec.recommended, 180);
  assert.equal(rec.shouldChange, true);
});

test('parseThpVmstat extracts thp counters', () => {
  const stats = parseThpVmstat('thp_fault_alloc 100\nthp_split_page 20\n');
  assert.equal(stats.thp_fault_alloc, 100);
});

test('computeMinFreeKbytesSafety warns when too low', () => {
  const calc = computeMinFreeKbytesSafety({ minFreeKbytes: 1000, ramMb: 16384, numaNodes: 2 });
  assert.equal(calc.safe, false);
});

test('parseSlabinfo returns top caches', () => {
  const text = 'slabinfo - version: 2.1\n# name <active_objs> <num_objs> <objsize> <objperslab> <pagesperslab>\ndentry 100 200 192 21 1\n';
  const slab = parseSlabinfo(text);
  assert.equal(slab.top[0].name, 'dentry');
});

test('parseKsmStats reads KSM metrics', () => {
  const ksm = parseKsmStats('run 1\npages_shared 1000\npages_sharing 500\n');
  assert.equal(ksm.run, true);
  assert.ok((ksm.sharedMb ?? 0) > 0);
});

test('auditProcessCapabilities flags CAP_SYS_ADMIN', () => {
  const rows = auditProcessCapabilities([{
    pid: 1, comm: 'test', capEff: '0000003fffffffff', capPerm: '0000003fffffffff',
  }]);
  assert.ok(rows[0].flagged);
});

test('detectVendorFanDaemonConflicts finds multiple daemons', () => {
  const c = detectVendorFanDaemonConflicts(
    [{ comm: 'nbfc' }, { comm: 'thinkfan' }],
    [],
  );
  assert.equal(c.conflict, true);
});

test('verifyResumeKernelParams detects UUID mismatch', () => {
  const v = verifyResumeKernelParams({ cmdlineResumeUuid: 'aaa', activeSwapUuid: 'bbb' });
  assert.equal(v.match, false);
});

test('buildUnifiedGpuOverview merges vendors', () => {
  const o = buildUnifiedGpuOverview({
    nvidia: [{ name: 'RTX', memory_used: '1000', memory_total: '8000', temperature_gpu: '55', power_draw: '30', clocks_gr: '1500' }],
    amd: [],
  });
  assert.equal(o.count, 1);
  assert.equal(o.cards[0].vendor, 'nvidia');
});

test('parseLsnsOutput groups namespaces', () => {
  const out = parseLsnsOutput('NS TYPE NPROCS PID COMMAND\nnet 4026531840 2 1 systemd\n');
  assert.ok(out.byType.net >= 1);
  assert.equal(out.namespaces[0].pid, 1);
});

test('scoreRootlessContainer grades security', () => {
  const s = scoreRootlessContainer({ userNamespace: false, runningAsRoot: true, capAdd: ['SYS_ADMIN'] });
  assert.equal(s.grade, 'D');
});

test('buildClockAccuracyReport flags low diversity', () => {
  const r = buildClockAccuracyReport({
    tracking: { offsetMs: 100, healthy: false, stratum: 3 },
    sources: { healthyCount: 1, lowDiversity: true },
    timedatectl: { ntp: true },
  });
  assert.equal(r.healthy, false);
  assert.ok(r.blockers.length > 0);
});

test('detectDisplayServer identifies Wayland', () => {
  const d = detectDisplayServer({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE' });
  assert.equal(d.compositor, 'kwin');
});

test('adviseBuildParallelism caps by RAM', () => {
  const b = adviseBuildParallelism({ cores: 16, ramMb: 4096 });
  assert.ok(b.recommended <= 2);
});

test('detectEnvLeaks flags password keys', () => {
  const leaks = detectEnvLeaks(['DB_PASSWORD=secret123', 'PATH=/usr/bin']);
  assert.equal(leaks.count, 1);
});

test('parseFlatpakPermissions surfaces risky grants', () => {
  const p = parseFlatpakPermissions('filesystem=home\nsockets=session-bus\n');
  assert.ok(p.risky.length > 0);
});

test('memoryManagementRule emits finding for OOM timeline', () => {
  const findings = memoryManagementRule({
    linuxWide: {
      subsystems: {
        memory: {
          oomTimeline: { total: 2 },
          minFree: { level: 'ok', message: 'Reserve is within the recommended range' },
          zswapZram: { advice: [] },
          swappiness: { shouldChange: false, reason: 'Already matched', recommended: 60 },
          pressure: { level: 'ok' },
        },
      },
    },
  });
  assert.ok(findings.some(f => f.id === 'recent-oom-kills'));
});
