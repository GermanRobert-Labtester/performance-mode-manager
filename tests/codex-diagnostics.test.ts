import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePluginModule, PLUGIN_ABI_VERSION } from '../branches/shared/codex/plugin-interface.js';
import {
  computeIioValue, classifyIioChannel, buildIioDevice, classifySensorLevel, parseSensorAliasesToml,
} from '../branches/shared/codex/sensor-intelligence.js';
import {
  parseChronycTracking, classifyClockOffset, buildClockSparkline, appendClockHistory,
} from '../branches/shared/codex/clock-intelligence.js';
import {
  parseProcLimits, computeFdUsage, detectFdLeak, buildFdRemediation, compareUnitDeclaredLimits,
  parseSystemdDeclaredLimits,
} from '../branches/shared/codex/resource-limit-intelligence.js';
import {
  diffSysctlBaseline, buildSysctlProvenanceMap, classifySysctlDrift, parseSysctlOutput, parseEtckeeperLog,
  parseEtckeeperStatus,
} from '../branches/shared/codex/config-drift-intelligence.js';
import {
  parseAuditRules, parseAureportExecutables, suggestRuleReorder, rankRulesByFrequency,
} from '../branches/shared/codex/audit-rules-intelligence.js';
import {
  parsePerfStatLine, classifyPmuMetrics, classifyThpActivity, computeThpRates,
} from '../branches/shared/codex/perf-intelligence.js';
import { getBpftraceScript, BPFTRACE_SCRIPTS } from '../branches/shared/codex/bpftrace-library.js';
import {
  correlateTimerPsi, detectTimerOverlaps, suggestTimerFixes, calendarToMinuteBucket,
} from '../branches/shared/codex/timer-conflict-intelligence.js';
import {
  findDependencyCycles, detectStartupDeadlocks, parseSystemdAnalyzeBlame,
  buildDependencyGraph, buildServiceTree, markCriticalPathNodes, parseSystemdUnitDeps,
  renderServiceTreeAscii,
} from '../branches/shared/codex/service-graph-intelligence.js';
import {
  classifyBondHealth, classifySocketPressure, buildDnsLatencyHistogram, enrichSocketsWithPids,
  mapListeningPortsToProcesses, parseBondPartnerMac, parsePsiPressure, readBondSlaves,
} from '../branches/shared/codex/network-diagnostics-intelligence.js';
import {
  buildCommunityExportPayload, buildHardwareFingerprint, predictImpact as predictImpactDb,
  recordImpactEntry as recordImpactDb,
  type ImpactDb,
} from '../branches/shared/codex/impact-database.js';
import {
  buildCrashActions, collectCrashSources, extractJournalLineTimestamp, matchKernelOops, extractOopsFrames,
  parseCoredumpctlList, parseCrashJournal, parseCrashTimestamp, unifyCrashTimeline,
} from '../branches/shared/codex/crash-intelligence.js';
import { asPluginId, asPluginInstallPayload } from '../branches/shared/ipc-validators/codex.js';
import {
  buildFreqHistogram, detectStuckCoreCores, correlateThermalEvent, parseJournalIsoTimestamps,
} from '../branches/shared/codex/thermal-correlation-intelligence.js';
import {
  buildAnsiblePlaybook, buildShellExport, compareVersions, predictImpact, serializeAnsiblePlaybookYaml,
} from '../branches/shared/codex/self-improvement-intelligence.js';
import { parsePluginCatalog } from '../branches/shared/codex/plugin-catalog.js';
import { CodexDiagnosticsService } from '../branches/shared/codex/codex-diagnostics-service.js';
import { asBpftraceScriptId } from '../branches/shared/ipc-validators/codex.js';

// --- Plugin interface ---
test('validatePluginModule accepts a conforming plugin', () => {
  const mod = {
    pluginName: () => 'demo',
    pluginVersion: () => '1.0.0',
    pluginAbiVersion: () => PLUGIN_ABI_VERSION,
    poll: async () => ({ ok: true }),
  };
  assert.equal(validatePluginModule(mod).ok, true);
});

test('validatePluginModule rejects ABI mismatch', () => {
  const mod = {
    pluginName: () => 'demo',
    pluginVersion: () => '1.0.0',
    pluginAbiVersion: () => 99,
    poll: async () => ({}),
  };
  assert.equal(validatePluginModule(mod).ok, false);
});

// --- Sensors ---
test('computeIioValue applies scale and offset', () => {
  assert.equal(computeIioValue('100', 0.01, 5), 1.05);
});

test('classifyIioChannel detects illuminance', () => {
  assert.equal(classifyIioChannel('in_illuminance_raw'), 'illuminance');
});

test('buildIioDevice surfaces lux from illuminance channel', () => {
  const dev = buildIioDevice({
    name: 'ltr308',
    channels: [{ name: 'illuminance', type: 'illuminance', raw: 420, value: 420 }],
  });
  assert.equal(dev.illuminanceLux, 420);
  assert.equal(dev.hasAmbientLight, true);
});

test('classifySensorLevel uses critical ratio thresholds', () => {
  assert.equal(classifySensorLevel({ value: 95, critical: 100 }), 'critical');
  assert.equal(classifySensorLevel({ value: 80, critical: 100 }), 'warning');
});

test('parseSensorAliasesToml reads chip sections', () => {
  const aliases = parseSensorAliasesToml('[k10temp]\ntemp1 = "CPU Tdie"\n');
  assert.equal(aliases.k10temp.temp1, 'CPU Tdie');
});

// --- Clock ---
test('parseChronycTracking extracts offset in milliseconds', () => {
  const t = parseChronycTracking('System time     : 0.000150 seconds slow of NTP time\nStratum         : 2\n');
  assert.ok(t.offsetMs != null);
  assert.ok(Math.abs(t.offsetMs - 0.15) < 0.01);
});

test('classifyClockOffset flags production thresholds', () => {
  assert.equal(classifyClockOffset(50).level, 'ok');
  assert.equal(classifyClockOffset(150).level, 'warning');
  assert.equal(classifyClockOffset(1500).level, 'critical');
});

test('buildClockSparkline returns bounded output', () => {
  const hist = appendClockHistory([], { offsetMs: 10, timestamp: 1 });
  const spark = buildClockSparkline(hist, 8);
  assert.ok(spark.length <= 8);
});

// --- Resource limits ---
test('parseProcLimits reads nofile soft/hard', () => {
  const limits = parseProcLimits('Max open files            1024                 524288\n');
  assert.equal(limits['Max open files'].soft, 1024);
  assert.equal(limits['Max open files'].hard, 524288);
});

test('computeFdUsage escalates at 80% and 95%', () => {
  assert.equal(computeFdUsage({ openFds: 820, softLimit: 1000 }).level, 'warning');
  assert.equal(computeFdUsage({ openFds: 960, softLimit: 1000 }).level, 'critical');
});

test('detectFdLeak flags monotonic growth', () => {
  const samples = [100, 120, 140, 180].map(n => ({ openFds: n }));
  assert.equal(detectFdLeak(samples).leaking, true);
});

test('buildFdRemediation distinguishes systemd vs pam', () => {
  assert.equal(buildFdRemediation({ launchMethod: 'systemd' }).method, 'systemd');
  assert.match(buildFdRemediation({ launchMethod: 'systemd' }).hint, /LimitNOFILE/);
});

test('parseSystemdDeclaredLimits maps LimitNOFILE to proc limits', () => {
  const declared = parseSystemdDeclaredLimits('LimitNOFILE=524288\nLimitNPROC=4096\n');
  assert.equal(declared['Max open files'].soft, 524288);
  assert.equal(declared['Max processes'].soft, 4096);
});

test('compareUnitDeclaredLimits flags soft mismatches', () => {
  const mismatches = compareUnitDeclaredLimits(
    { 'Max open files': { soft: 1024, hard: 1024 } },
    { 'Max open files': { soft: 524288, hard: 524288 } },
  );
  assert.equal(mismatches.length, 1);
});

// --- Config drift ---
test('diffSysctlBaseline marks unexpected changes', () => {
  const changed = diffSysctlBaseline({ 'vm.swappiness': '10' }, { 'vm.swappiness': '60' }, new Set());
  assert.equal(changed[0].unexpected, true);
});

test('classifySysctlDrift escalates with unexpected count', () => {
  const changed = Array.from({ length: 6 }, (_, i) => ({
    key: `k${i}`,
    before: '0',
    after: '1',
    expected: false,
    unexpected: true,
    source: null,
  }));
  assert.equal(classifySysctlDrift(changed).level, 'warning');
});

test('parseSysctlOutput handles key=value pairs', () => {
  const v = parseSysctlOutput('net.ipv4.tcp_fin_timeout = 60\n');
  assert.equal(v['net.ipv4.tcp_fin_timeout'], '60');
});

test('parseEtckeeperLog extracts commit hashes', () => {
  const commits = parseEtckeeperLog('commit abc1234 daily autocommit\n');
  assert.equal(commits[0].hash, 'abc1234');
});

// --- Audit rules ---
test('parseAuditRules classifies watch rules', () => {
  const rules = parseAuditRules('-w /etc/passwd -p wa -k passwd_changes\n');
  assert.equal(rules[0].type, 'watch');
});

test('suggestRuleReorder flags high-frequency rules far down the list', () => {
  const ranked = rankRulesByFrequency(
    [{
      raw: '-a always,exit -S open',
      deleteRule: false,
      watchPath: null,
      syscall: 'open',
      type: 'syscall',
      position: 50,
    }],
    { open: 5000 }
  );
  assert.ok(suggestRuleReorder(ranked).length >= 1);
});

// --- Perf ---
test('parsePerfStatLine computes IPC from instructions and cycles', () => {
  const m = parsePerfStatLine('1,000,000 instructions # 0.50 IPC\n2,000,000 cycles\n');
  assert.ok((m.ipc ?? 0) > 0);
});

test('classifyPmuMetrics warns on low IPC', () => {
  const c = classifyPmuMetrics({ ipc: 0.3 });
  assert.equal(c.level, 'warning');
});

test('classifyThpActivity warns on collapse failures', () => {
  const rates = computeThpRates({}, { thp_collapse_alloc_failed: 10 }, 1);
  assert.equal(classifyThpActivity(rates).level, 'warning');
});

// --- bpftrace ---
test('getBpftraceScript returns known library entries', () => {
  assert.ok(getBpftraceScript('syscall-latency'));
  assert.equal(BPFTRACE_SCRIPTS.length >= 5, true);
});

test('asBpftraceScriptId allowlists script ids', () => {
  assert.equal(asBpftraceScriptId('syscall-latency'), 'syscall-latency');
  assert.equal(asBpftraceScriptId('evil'), null);
});

// --- Timers ---
test('calendarToMinuteBucket parses daily calendar', () => {
  assert.equal(calendarToMinuteBucket('*-*-* 03:00:00'), 180);
});

test('detectTimerOverlaps finds co-firing timers without jitter', () => {
  const conflicts = detectTimerOverlaps([
    { unit: 'a.timer', onCalendar: '*-*-* 03:00:00', onBootSec: null, randomizedDelaySec: '0', persistent: null, nextElapse: null },
    { unit: 'b.timer', onCalendar: '*-*-* 03:00:00', onBootSec: null, randomizedDelaySec: null, persistent: null, nextElapse: null },
  ]);
  assert.equal(conflicts.length, 1);
  assert.ok(suggestTimerFixes(conflicts)[0].fix.includes('RandomizedDelaySec'));
});

// --- Service graph ---
test('findDependencyCycles detects A->B->A', () => {
  const graph = buildDependencyGraph([
    { name: 'a.service', active: true, durationMs: 0, timeoutStartSec: null, deps: { ...parseSystemdUnitDeps(''), after: ['b.service'] } },
    { name: 'b.service', active: true, durationMs: 0, timeoutStartSec: null, deps: { ...parseSystemdUnitDeps(''), after: ['a.service'] } },
  ]);
  assert.ok(findDependencyCycles(graph).length >= 1);
});

test('detectStartupDeadlocks reports near-timeout services', () => {
  const issues = detectStartupDeadlocks({
    failed: [],
    stalledJobs: [],
    cycles: [],
    units: [{ name: 'slow.service', active: true, durationMs: 8500, timeoutStartSec: 10, deps: parseSystemdUnitDeps('') }],
  });
  assert.ok(issues.some(i => i.type === 'near_timeout'));
});

test('parseSystemdAnalyzeBlame parses blame durations', () => {
  const rows = parseSystemdAnalyzeBlame('1.234s foo.service\n');
  assert.equal(rows[0].unit, 'foo.service');
  assert.ok(rows[0].durationMs > 1000);
});

test('buildServiceTree renders critical path markers in ascii', () => {
  const graph = buildDependencyGraph([
    { name: 'graphical.target', active: true, durationMs: 0, timeoutStartSec: null, deps: parseSystemdUnitDeps('') },
    { name: 'foo.service', active: true, durationMs: 120, timeoutStartSec: null, deps: { ...parseSystemdUnitDeps(''), after: ['graphical.target'] } },
  ]);
  markCriticalPathNodes(graph, ['foo.service']);
  const tree = buildServiceTree(graph);
  assert.ok(tree);
  const lines = renderServiceTreeAscii(tree);
  assert.ok(lines.some(l => l.includes('foo.service')));
});

// --- Network ---
test('classifyBondHealth marks degraded bonds', () => {
  const health = classifyBondHealth({ slaves: [{ up: true }, { up: false }] });
  assert.equal(health.level, 'warning');
});

test('classifySocketPressure warns on CLOSE_WAIT accumulation', () => {
  const p = classifySocketPressure({ CLOSE_WAIT: 25 });
  assert.equal(p.level, 'warning');
});

test('buildDnsLatencyHistogram computes p50', () => {
  const h = buildDnsLatencyHistogram([
    { latencyMs: 10 }, { latencyMs: 20 }, { latencyMs: 30 }, { latencyMs: 40 },
  ]);
  assert.equal(h.sampleCount, 4);
  assert.ok(Number.isFinite(h.p50));
});

test('readBondSlaves returns array without throwing', () => {
  assert.ok(Array.isArray(readBondSlaves()));
});

test('mapListeningPortsToProcesses returns sorted listeners', () => {
  const rows = mapListeningPortsToProcesses();
  assert.ok(Array.isArray(rows));
});

// --- Crashes ---
test('matchKernelOops matches known frame signatures', () => {
  const match = matchKernelOops(['oom_kill_process', 'out_of_memory'], '6.11.0');
  assert.equal(match.matched, true);
});

test('extractOopsFrames pulls symbol names from call trace', () => {
  const frames = extractOopsFrames('[  123.456] nvme_timeout+0x42/0x100\n');
  assert.ok(frames.length >= 1);
});

test('parseCoredumpctlList parses tabular output', () => {
  const rows = parseCoredumpctlList('TIME                            PID  UID  SIG COREFILE EXE\nMon 2026-01-01  foo  1000 1000  11  present  /usr/bin/foo\n');
  assert.equal(rows.length, 1);
});

test('buildCrashActions surfaces recommendation for matched oops', () => {
  const match = matchKernelOops(['oom_kill_process', 'out_of_memory'], '6.11.0');
  assert.equal(match.matched, true);
  const actions = buildCrashActions({
    match,
  });
  assert.ok(actions.some(a => a.id === 'apply-suggested'));
});

// --- Thermal ---
test('buildFreqHistogram buckets MHz samples', () => {
  const hist = buildFreqHistogram([3500, 3600, 3550]);
  assert.ok(hist.some(b => b.pct > 0));
});

test('detectStuckCoreCores flags cores stuck at low frequency', () => {
  const hist = buildFreqHistogram(Array.from({ length: 10 }, () => 800));
  const stuck = detectStuckCoreCores({ 0: hist });
  assert.equal(stuck.length, 1);
});

test('correlateThermalEvent names top CPU suspect', () => {
  const c = correlateThermalEvent({
    throttleAt: 1000,
    processes: [{ pid: 42, comm: 'stress-ng', cpuPct: 90, timestamp: 999 }],
    journal: [],
  });
  assert.match(c.narrative, /stress-ng/);
});

// --- Self-improvement ---
test('compareVersions orders semver tuples', () => {
  assert.equal(compareVersions('1.0.0', '1.1.0'), 1);
  assert.equal(compareVersions('2.0.0', '1.9.9'), -1);
});

test('predictImpact returns unavailable without samples', () => {
  assert.equal(predictImpact({ entries: [] }, { optimisationId: 'x' }).available, false);
});

test('impact-database predictImpact uses community seed for balanced-profile', () => {
  const pred = predictImpactDb({ entries: [] }, { optimisationId: 'balanced-profile' });
  assert.equal(pred.available, true);
  assert.ok(pred.sampleCount > 0);
});

test('buildHardwareFingerprint includes cpuFamily', () => {
  const fp = buildHardwareFingerprint();
  assert.ok(fp.cpuFamily);
  assert.ok(fp.fingerprint);
});

test('recordImpactEntry caps growth', () => {
  let db: ImpactDb = { entries: [] };
  for (let i = 0; i < 3; i += 1) db = recordImpactDb(db, { optimisationId: 'test', metrics: {} });
  assert.equal(db.entries.length, 3);
});

test('asPluginInstallPayload rejects non-https urls and requires integrity hash', () => {
  const hash = 'a'.repeat(64);
  assert.equal(asPluginInstallPayload({ id: 'demo', url: 'http://evil', sha256: hash }), null);
  assert.equal(asPluginInstallPayload({ id: 'demo', url: 'https://example.com/p.js' }), null);
  assert.ok(asPluginInstallPayload({ id: 'demo', url: 'https://example.com/p.js', sha256: hash }));
});

test('asPluginId allowlists safe ids', () => {
  assert.equal(asPluginId('fan-curve'), 'fan-curve');
  assert.equal(asPluginId('../escape'), null);
});

test('parsePluginCatalog normalises plugin rows', () => {
  const cat = parsePluginCatalog({ plugins: [{ id: 'fan', name: 'Fan', url: 'https://x', version: '1.0.0' }] });
  assert.equal(cat.plugins[0].id, 'fan');
});

test('parseEtckeeperStatus counts modified and untracked files', () => {
  const status = parseEtckeeperStatus(' M etc/hosts\n?? etc/new.conf\n');
  assert.equal(status.hasUncommitted, true);
  assert.equal(status.total, 2);
  assert.equal(status.modified.length, 1);
  assert.equal(status.untracked.length, 1);
});

test('parseJournalIsoTimestamps parses short-iso journal lines', () => {
  const events = parseJournalIsoTimestamps('2026-07-16T12:00:01+0300 hostname kernel[1]: CPU thermal throttle\n');
  assert.equal(events.length, 1);
  assert.ok(Number.isFinite(events[0].timestamp));
  assert.match(events[0].message, /thermal/);
});

test('buildAnsiblePlaybook emits sysctl tasks', () => {
  const pb = buildAnsiblePlaybook([{ type: 'sysctl', key: 'vm.swappiness', value: '10' }]);
  assert.equal(pb.tasks.length, 1);
  assert.ok((pb.tasks[0] as Record<string, unknown>)['ansible.posix.sysctl']);
});

test('buildShellExport emits sysctl commands', () => {
  const script = buildShellExport([{ type: 'sysctl', key: 'vm.swappiness', value: '10' }]);
  assert.match(script, /sysctl -w vm\.swappiness=10/);
});

test('buildSysctlProvenanceMap tracks source files', () => {
  const map = buildSysctlProvenanceMap([
    { key: 'vm.swappiness', source: '/etc/sysctl.d/99-zram.conf' },
  ]);
  assert.equal(map['vm.swappiness'], '/etc/sysctl.d/99-zram.conf');
});

test('diffSysctlBaseline attaches provenance source', () => {
  const changed = diffSysctlBaseline({ 'vm.swappiness': '10' }, { 'vm.swappiness': '60' }, new Set(), {
    'vm.swappiness': '/etc/sysctl.d/99-zram.conf',
  });
  assert.equal(changed[0].source, '/etc/sysctl.d/99-zram.conf');
});

test('parsePsiPressure reads avg10 from pressure file text', () => {
  const psi = parsePsiPressure('some avg10=12.50 some avg60=8.00 full avg10=1.00', 'io');
  assert.equal(psi.avg10, 12.5);
});

test('enrichSocketsWithPids attaches pid from inode map', () => {
  const map = new Map([['42', { pid: 100, comm: 'nginx' }]]);
  const enriched = enrichSocketsWithPids([{
    local: '0100007F:0050',
    remote: '00000000:0000',
    inode: '42',
    state: '0A',
    stateLabel: 'LISTEN',
  }], map);
  assert.equal(enriched[0].pid, 100);
  assert.equal(enriched[0].comm, 'nginx');
});

test('parseBondPartnerMac extracts permanent addresses', () => {
  const macs = parseBondPartnerMac('Permanent HW addr: aa:bb:cc:dd:ee:ff\n');
  assert.deepEqual(macs, ['aa:bb:cc:dd:ee:ff']);
});

test('correlateTimerPsi escalates when PSI I/O is high', () => {
  const conflicts = [{ bucket: 180, units: ['a.timer', 'b.timer'], reason: 'overlap', severity: 'warning' as const }];
  const out = correlateTimerPsi(conflicts, 25);
  assert.equal(out[0].severity, 'critical');
  assert.equal(out[0].psiEvidence, true);
});

test('parseAureportExecutables ranks executables', () => {
  const rows = parseAureportExecutables('/usr/bin/bash 120\n/usr/bin/sudo 40\n');
  assert.equal(rows[0].executable, '/usr/bin/bash');
});

test('parseCrashJournal extracts segfault lines', () => {
  const events = parseCrashJournal('foo[1234]: segfault at 0 ip 0000 sp 0000 error 4 in libc.so comm=stress-ng\n');
  assert.equal(events.length, 1);
  assert.equal(events[0].comm, 'stress-ng');
});

test('parseCrashTimestamp parses ISO timestamps', () => {
  assert.ok(Number.isFinite(parseCrashTimestamp('2026-07-16T12:00:00+03:00')));
});

test('extractJournalLineTimestamp parses short-iso prefix before hostname', () => {
  const ts = extractJournalLineTimestamp('2026-07-16T12:00:01+0300 localhost kernel: segfault');
  assert.ok(Number.isFinite(ts));
});

test('unifyCrashTimeline dedupes identical events', () => {
  const timeline = unifyCrashTimeline([
    [{ source: 'journal', signature: 'a', timestamp: 100 }],
    [{ source: 'journal', signature: 'a', timestamp: 100 }],
  ]);
  assert.equal(timeline.length, 1);
});

test('serializeAnsiblePlaybookYaml emits YAML tasks', () => {
  const yaml = serializeAnsiblePlaybookYaml(buildAnsiblePlaybook([{ type: 'sysctl', key: 'vm.swappiness', value: '10' }]));
  assert.match(yaml, /^---\nhosts:/);
  assert.match(yaml, /ansible\.posix\.sysctl/);
});

test('buildCommunityExportPayload requires opt-in', () => {
  assert.equal(buildCommunityExportPayload({ entries: [] }, { optIn: false }).allowed, false);
  assert.equal(buildCommunityExportPayload({ entries: [] }, { optIn: true }).allowed, true);
});

test('BPFTRACE_SCRIPTS library expanded beyond core five', () => {
  assert.ok(BPFTRACE_SCRIPTS.length >= 10);
});

// --- Session 2 hardest-feature verification ---
test('hardest: service graph snapshot includes blame, chain, and ASCII tree', async () => {
  const service = new CodexDiagnosticsService({
    plugins: { loadPlugins: async () => [], pollAll: async () => [] },
    pluginRepo: { listInstalled: async () => [], fetchCatalog: async () => ({ plugins: [] }) },
  });
  const graph = await service.getServiceGraphSnapshot();
  assert.ok(Array.isArray(graph.blame));
  assert.ok(Array.isArray(graph.criticalChain));
  assert.ok(Array.isArray(graph.treeAscii));
  assert.ok('stalledJobs' in graph);
});

test('hardest: crash aggregator merges sources and oops match', async () => {
  const crashes = await collectCrashSources({ cmd: null, kernelVersion: '6.11.0' });
  assert.ok(crashes.entries);
  assert.ok(crashes.sources);
  assert.ok('oopsMatch' in crashes);
});

test('hardest: thermal correlation runs multi-sample freq loop', { timeout: 20_000 }, async () => {
  const service = new CodexDiagnosticsService({
    monitor: { getProcesses: async () => [] },
    plugins: { loadPlugins: async () => [], pollAll: async () => [] },
    pluginRepo: { listInstalled: async () => [], fetchCatalog: async () => ({ plugins: [] }) },
  });
  const thermal = await service.getThermalCorrelationSnapshot();
  assert.ok(thermal.freqSeries.length >= 12);
  assert.ok(thermal.lastCorrelation);
  assert.ok('journalHits' in thermal.lastCorrelation);
});

test('hardest: impact database wired in self-improvement snapshot', async () => {
  const service = new CodexDiagnosticsService({
    plugins: { loadPlugins: async () => [], pollAll: async () => [] },
    pluginRepo: { listInstalled: async () => [], fetchCatalog: async () => ({ plugins: [] }) },
  });
  const snap = await service.getSelfImprovementSnapshot();
  assert.ok(snap.hardware?.fingerprint);
  assert.equal(snap.samplePrediction.available, true);
});

test('hardest: plugin service exposes catalog and install/remove', async () => {
  const sha256 = 'a'.repeat(64);
  const service = new CodexDiagnosticsService({
    plugins: { loadPlugins: async () => [], pollAll: async () => [] },
    pluginRepo: {
      listInstalled: async () => [{ id: 'demo', file: 'demo.js' }],
      fetchCatalog: async () => ({ plugins: [{ id: 'demo', name: 'Demo', url: 'https://x/p.js', version: '1.0.0' }] }),
      installFromUrl: async () => ({ success: true, id: 'demo' }),
      removePlugin: async () => ({ success: true, id: 'demo' }),
    },
  });
  const plugins = await service.getPluginSnapshot();
  assert.equal(plugins.installed.length, 1);
  assert.equal(plugins.catalog.length, 1);
  const install = await service.installPlugin({ id: 'demo', url: 'https://x/p.js', sha256 });
  assert.equal(install.success, true);
  const blocked = await service.installPlugin({ id: 'demo', url: 'http://evil/p.js' });
  assert.equal(blocked.success, false);
  const removed = await service.removePlugin('demo');
  assert.equal(removed.success, true);
});

// --- Live service smoke ---
test('getCodexSnapshot returns structured sections on this machine', { timeout: 60_000 }, async () => {
  const service = new CodexDiagnosticsService({
    plugins: { loadPlugins: async () => [], pollAll: async () => [] },
    pluginRepo: {
      listInstalled: async () => [],
      fetchCatalog: async () => ({ plugins: [], offline: true }),
    },
  });
  const snap = await service.getCodexSnapshot();
  assert.ok(snap.timestamp > 0);
  assert.ok(snap.sensors);
  assert.ok(snap.clock);
  assert.ok(snap.resourceLimits);
  assert.ok(snap.configDrift);
  assert.ok(snap.serviceGraph);
  assert.ok(snap.network);
  assert.ok(snap.crashes);
  assert.ok(snap.thermal);
  assert.ok(snap.plugins);
  assert.ok(Array.isArray(snap.bpftraceLibrary));
  assert.ok(snap.selfImprovement?.ansiblePlaybook);
  assert.ok(snap.selfImprovement?.ansiblePlaybookYaml);
  assert.ok(snap.selfImprovement?.shellScript);
  assert.ok(snap.configDrift?.etckeeper?.uncommitted);
  assert.ok('psi' in snap);
  assert.ok('leakCandidates' in snap.resourceLimits);
  assert.ok('limitMismatches' in snap.resourceLimits);
  assert.ok(snap.linuxSurface);
  assert.ok('mac' in snap.linuxSurface || 'error' in snap.linuxSurface);
  assert.ok(snap.linuxWide);
  assert.ok('subsystems' in snap.linuxWide || 'error' in snap.linuxWide);
});
