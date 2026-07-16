// Unified Codex diagnostics orchestrator — immediate deep system diagnostics.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { assertSafeSystemPath } from '../safe-path.js';

import defaultMonitor from '../monitoring/monitor-service.js';
import pluginHost from './plugin-host.js';
import { BPFTRACE_SCRIPTS } from './bpftrace-library.js';
import { DEFAULT_CATALOG_URL } from './plugin-catalog.js';
import {
  buildIioDevice, classifyIioChannel, computeIioValue, groupHwmonSensors,
  parseIioOffset, parseIioScale, parseHwmonLabel, parseSensorAliasesToml, parseSensorsJson,
} from './sensor-intelligence.js';
import { parseSysctlFile } from '../monitoring/config-intelligence.js';
import {
  appendClockHistory, buildClockSparkline, classifyClockOffset,
  parseChronycActivity, parseChronycTracking,
} from './clock-intelligence.js';
import {
  auditResourceLimits, buildFdRemediation, compareUnitDeclaredLimits, computeFdUsage, detectFdLeak,
  parseProcLimits, parseSystemdDeclaredLimits,
} from './resource-limit-intelligence.js';
import {
  buildDriftTimeline, buildSysctlProvenanceMap, classifySysctlDrift, diffSysctlBaseline,
  parseEtckeeperLog, parseEtckeeperStatus, parseGitDiffStat, parseSysctlOutput,
} from './config-drift-intelligence.js';
import {
  estimateAuditOverhead, parseAuditRules, parseAureportExecutables, parseAureportSummary,
  rankRulesByFrequency, suggestRuleReorder,
} from './audit-rules-intelligence.js';
import {
  classifyPmuMetrics, classifyThpActivity, computeThpRates, parsePerfStatLine, parseVmstatCounters,
} from './perf-intelligence.js';
import {
  correlateTimerPsi, detectTimerOverlaps, parseTimerUnitShow, suggestTimerFixes,
} from './timer-conflict-intelligence.js';
import {
  buildDependencyGraph, buildServiceTree, computeCriticalPath, detectStartupDeadlocks,
  findDependencyCycles, markCriticalPathNodes, parseSocketActivation, parseSystemdAnalyzeBlame,
  parseSystemdAnalyzeCriticalChain, parseSystemdListJobs, parseSystemdUnitDeps, renderServiceTreeAscii,
} from './service-graph-intelligence.js';
import {
  aggregateSocketStates, buildInodePidMap, classifyBondHealth, classifySocketPressure, compareDnsLatency,
  enrichSocketsWithPids, getBondFailoverTimeline, mapListeningPortsToProcesses, parseBondingMii,
  parseBondPartnerMac, parseProcNetTcp, parsePsiPressure,
} from './network-diagnostics-intelligence.js';
import { collectCrashSources } from './crash-intelligence.js';
import {
  buildFreqHistogram, buildThermalTimeline, correlateFanWithTemp, correlateThermalEvent,
  detectStuckCoreCores, detectThrottleFromFreqDrop, parseJournalIsoTimestamps, sampleFreqSeries,
} from './thermal-correlation-intelligence.js';
import {
  buildAnsiblePlaybook, buildShellExport, compareVersions, parseGitHubRelease, serializeAnsiblePlaybookYaml,
} from './self-improvement-intelligence.js';
import {
  IMPACT_DB_FILE, buildCommunityExportPayload, buildHardwareFingerprint, loadImpactDb, predictImpact,
  recordImpactEntry, saveImpactDb,
} from './impact-database.js';
import pluginService from './plugin-service.js';
import linuxSurface from '../monitoring/linux-surface-service.js';
import linuxWide from '../monitoring/linux-wide-service.js';
import { getLinuxDeepSnapshot } from '../linux-deep/index.js';
import { getLinuxV3Snapshot } from '../linux-v3/index.js';
import { getLinuxV4Snapshot } from '../linux-v4/index.js';
import { getLinuxV5Snapshot } from '../linux-v5/index.js';
import { getLinuxV6Snapshot } from '../linux-v6/index.js';
import { getLinuxV7Snapshot } from '../linux-v7/index.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CLOCK_HISTORY_FILE = path.join(CONFIG_DIR, 'clock-history.json');
const SYSCTL_BASELINE_FILE = path.join(CONFIG_DIR, 'sysctl-baseline.json');
const SENSOR_ALIASES_FILE = path.join(CONFIG_DIR, 'sensor_aliases.toml');
const FD_HISTORY_FILE = path.join(CONFIG_DIR, 'fd-history.json');

const SYSTEMD_LIMIT_PROPS = [
  'LimitNOFILE', 'LimitNPROC', 'LimitCORE', 'LimitSTACK', 'LimitRSS', 'LimitAS', 'LimitMEMLOCK', 'LimitRTTIME',
].join(',');

async function readPsiSnapshot() {
  const resources = ['cpu', 'memory', 'io'];
  const out = {};
  for (const resource of resources) {
    const text = await readSys(`/proc/pressure/${resource}`);
    out[resource] = parsePsiPressure(text ?? '', resource);
  }
  return out;
}

async function loadFdHistory() {
  try {
    return JSON.parse(await fs.readFile(FD_HISTORY_FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function saveFdHistory(history) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  const trimmed = {};
  for (const [pid, samples] of Object.entries(history)) {
    trimmed[pid] = (samples ?? []).slice(-8);
  }
  await fs.writeFile(FD_HISTORY_FILE, JSON.stringify(trimmed));
}

async function readSys(filePath) {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return (await fs.readFile(safe, 'utf8')).trim();
  } catch {
    return null;
  }
}

async function cmd(binary, args, timeout = 12_000) {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

async function listDir(dir) {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export class CodexDiagnosticsService {
  constructor({ monitor = defaultMonitor, plugins = pluginHost, pluginRepo = pluginService } = {}) {
    this.monitor = monitor;
    this.plugins = plugins;
    this.pluginRepo = pluginRepo;
  }

  async getCodexSnapshot() {
    const [
      sensors, clock, resourceLimits, configDrift, auditRules, perf, timers,
      serviceGraph, network, crashes, thermal, selfImprovement, pluginData, linuxSurfaceData, linuxWideData, linuxDeepData, linuxV3Data, linuxV4Data, linuxV5Data, linuxV6Data, linuxV7Data,
    ] = await Promise.all([
      this.getSensorSnapshot(),
      this.getClockSnapshot(),
      this.getResourceLimitSnapshot(),
      this.getConfigDriftSnapshot(),
      this.getAuditRulesSnapshot(),
      this.getPerfSnapshot(),
      this.getTimerConflictSnapshot(),
      this.getServiceGraphSnapshot(),
      this.getNetworkDiagnosticsSnapshot(),
      this.getCrashSnapshot(),
      this.getThermalCorrelationSnapshot(),
      this.getSelfImprovementSnapshot(),
      this.getPluginSnapshot(),
      linuxSurface.getSnapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-surface-unavailable' })),
      linuxWide.getSnapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-wide-unavailable' })),
      getLinuxDeepSnapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-deep-unavailable' })),
      getLinuxV3Snapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-v3-unavailable' })),
      getLinuxV4Snapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-v4-unavailable' })),
      getLinuxV5Snapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-v5-unavailable' })),
      getLinuxV6Snapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-v6-unavailable' })),
      getLinuxV7Snapshot().catch(() => ({ timestamp: Date.now(), error: 'linux-v7-unavailable' })),
    ]);

    const ansibleOptimisations = (configDrift.sysctl?.changed ?? [])
      .filter(c => c.after != null && !c.expected)
      .slice(0, 12)
      .map(c => ({ type: 'sysctl', key: c.key, value: c.after, description: `Restore ${c.key}` }));
    const ansiblePlaybook = buildAnsiblePlaybook(ansibleOptimisations);

    const shellOptimisations = [
      ...ansibleOptimisations,
      ...(resourceLimits.fdAlerts ?? []).slice(0, 5).map(a => ({
        type: 'comment',
        description: a.remediation?.hint ?? `Review FD usage for PID ${a.pid}`,
      })),
    ];

    return {
      timestamp: Date.now(),
      psi: resourceLimits.psi ?? thermal.psi ?? null,
      sensors,
      clock,
      resourceLimits,
      configDrift,
      auditRules,
      perf,
      timers,
      serviceGraph,
      network,
      crashes,
      thermal,
      selfImprovement: {
        ...selfImprovement,
        ansiblePlaybook,
        ansiblePlaybookYaml: serializeAnsiblePlaybookYaml(ansiblePlaybook),
        shellScript: buildShellExport(shellOptimisations),
      },
      plugins: pluginData,
      bpftraceLibrary: BPFTRACE_SCRIPTS,
      linuxSurface: linuxSurfaceData,
      linuxWide: linuxWideData,
      linuxDeep: linuxDeepData,
      linuxV3: linuxV3Data,
      linuxV4: linuxV4Data,
      linuxV5: linuxV5Data,
      linuxV6: linuxV6Data,
      linuxV7: linuxV7Data,
    };
  }

  async getSensorSnapshot() {
    const iioBase = '/sys/bus/iio/devices';
    const iioDevices = [];
    for (const entry of await listDir(iioBase)) {
      const base = path.join(iioBase, entry);
      const name = await readSys(path.join(base, 'name'));
      const channels = [];
      for (const file of await listDir(base)) {
        if (!file.startsWith('in_') || !file.endsWith('_raw')) continue;
        const channel = file.replace(/^in_/, '').replace(/_raw$/, '');
        const raw = await readSys(path.join(base, file));
        const scale = parseIioScale(await readSys(path.join(base, `in_${channel}_scale`)));
        const offset = parseIioOffset(await readSys(path.join(base, `in_${channel}_offset`)));
        channels.push({
          name: channel,
          type: classifyIioChannel(channel),
          raw: Number.parseInt(raw, 10),
          value: computeIioValue(raw, scale, offset),
        });
      }
      const freq = await readSys(path.join(base, 'sampling_frequency'));
      iioDevices.push(buildIioDevice({
        name: name ?? entry,
        channels,
        samplingFrequencyHz: Number.parseFloat(freq),
      }));
    }

    const aliases = parseSensorAliasesToml(await fs.readFile(SENSOR_ALIASES_FILE, 'utf8').catch(() => ''));
    const hwmonChips = [];
    for (const entry of await listDir('/sys/class/hwmon')) {
      const base = path.join('/sys/class/hwmon', entry);
      const chipName = await readSys(path.join(base, 'name'));
      const sensors = [];
      for (const file of await listDir(base)) {
        const temp = /^temp(\d+)_input$/.exec(file);
        const fan = /^fan(\d+)_input$/.exec(file);
        const volt = /^in(\d+)_input$/.exec(file);
        const match = temp ?? fan ?? volt;
        if (!match) continue;
        const idx = match[1];
        const type = temp ? 'temp' : fan ? 'fan' : 'in';
        const value = Number.parseInt(await readSys(path.join(base, file)), 10);
        const label = parseHwmonLabel(await readSys(path.join(base, `${type}${idx}_label`)));
        const crit = type === 'temp'
          ? Number.parseInt(await readSys(path.join(base, `temp${idx}_crit`)), 10)
          : null;
        const alias = aliases[chipName ?? entry]?.[`${type}${idx}`];
        sensors.push({
          type, index: Number.parseInt(idx, 10), value, label, alias,
          warn: Number.isFinite(crit) ? crit * 0.75 : null,
          critical: crit,
        });
      }
      if (sensors.length) hwmonChips.push({ chip: chipName ?? entry, sensors });
    }

    const sensorsJson = await cmd('sensors', ['-u', '-j']);
    const libsensors = parseSensorsJson(sensorsJson ?? '');

    return {
      iio: iioDevices,
      hwmon: groupHwmonSensors(hwmonChips),
      libsensors,
      libsensorsAvailable: Boolean(sensorsJson),
      aliasFile: SENSOR_ALIASES_FILE,
    };
  }

  async getClockSnapshot() {
    const trackingText = await cmd('chronyc', ['tracking']);
    const activityText = await cmd('chronyc', ['activity']);
    const tracking = parseChronycTracking(trackingText ?? '');
    const activity = parseChronycActivity(activityText ?? '');
    const classification = classifyClockOffset(tracking.offsetMs);
    let history = [];
    try {
      history = JSON.parse(await fs.readFile(CLOCK_HISTORY_FILE, 'utf8'));
    } catch { /* empty */ }
    if (Number.isFinite(tracking.offsetMs)) {
      history = appendClockHistory(history, { offsetMs: tracking.offsetMs, timestamp: Date.now() });
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      await fs.writeFile(CLOCK_HISTORY_FILE, JSON.stringify(history.slice(-288)));
    }
    const recommendations = [];
    if (tracking.makestepHint) recommendations.push(tracking.makestepHint);
    if (classification.level === 'warning' || classification.level === 'critical') {
      recommendations.push('Clock offset may affect benchmark comparability');
    }
    return {
      available: Boolean(trackingText),
      tracking,
      activity,
      classification,
      sparkline: buildClockSparkline(history),
      historyPoints: history.length,
      recommendations,
    };
  }

  async getResourceLimitSnapshot() {
    const processes = await this.monitor.getProcesses().catch(() => []);
    const rows = [];
    const fdAlerts = [];
    const leakCandidates = [];
    const limitMismatches = [];
    const fdHistory = await loadFdHistory();
    const now = Date.now();

    for (const proc of processes.slice(0, 80)) {
      const pid = proc.pid;
      const limitsText = await readSys(`/proc/${pid}/limits`);
      if (!limitsText) continue;
      const limits = parseProcLimits(limitsText);
      let openFds = 0;
      try {
        openFds = (await listDir(`/proc/${pid}/fd`)).length;
      } catch { /* process exited */ }
      const nofile = limits['Max open files'];
      const fdUsage = computeFdUsage({ openFds, softLimit: nofile?.soft });
      if (fdUsage.level !== 'ok' && fdUsage.level !== 'unknown') {
        fdAlerts.push({
          pid, comm: proc.name, ...fdUsage,
          remediation: buildFdRemediation({ launchMethod: proc.systemdUnit ? 'systemd' : 'pam', pid, unitName: proc.systemdUnit }),
        });
      }

      const histKey = String(pid);
      const samples = [...(fdHistory[histKey] ?? []), { openFds, timestamp: now }].slice(-8);
      fdHistory[histKey] = samples;
      const leak = detectFdLeak(samples);
      if (leak.leaking) {
        leakCandidates.push({
          pid, comm: proc.name, ...leak,
          remediation: buildFdRemediation({ launchMethod: proc.systemdUnit ? 'systemd' : 'pam', pid, unitName: proc.systemdUnit }),
        });
      }

      if (proc.systemdUnit) {
        const show = await cmd('systemctl', ['show', proc.systemdUnit, `--property=${SYSTEMD_LIMIT_PROPS}`]);
        const declared = parseSystemdDeclaredLimits(show ?? '');
        const mismatches = compareUnitDeclaredLimits(declared, limits);
        if (mismatches.length) {
          limitMismatches.push({ pid, comm: proc.name, unit: proc.systemdUnit, mismatches });
        }
      }

      const nonDefault = Object.entries(limits).filter(([, v]) => v.soft !== Infinity && v.soft !== 1024);
      rows.push({ pid, comm: proc.name, limits, openFds, fdUsage, nonDefault: nonDefault.map(([k]) => k) });
    }

    await saveFdHistory(fdHistory);
    const psi = await readPsiSnapshot();

    return {
      audit: auditResourceLimits(rows),
      fdAlerts: fdAlerts.sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0)).slice(0, 20),
      leakCandidates: leakCandidates.sort((a, b) => (b.growth ?? 0) - (a.growth ?? 0)).slice(0, 15),
      limitMismatches: limitMismatches.slice(0, 15),
      psi,
    };
  }

  async getConfigDriftSnapshot() {
    const etckeeperDir = '/var/lib/etckeeper';
    const gitLog = await cmd('git', ['-C', etckeeperDir, 'log', '--oneline', '-n', '20']);
    const commits = parseEtckeeperLog(gitLog ?? '');
    const diffByHash = {};
    for (const commit of commits.slice(0, 5)) {
      const diff = await cmd('git', ['-C', etckeeperDir, 'show', '--stat', '--oneline', commit.hash]);
      diffByHash[commit.hash] = parseGitDiffStat(diff ?? '');
    }
    const timeline = buildDriftTimeline(commits, diffByHash);
    const statusText = await cmd('git', ['-C', etckeeperDir, 'status', '--porcelain']);
    const uncommitted = parseEtckeeperStatus(statusText ?? '');
    const etckeeperAvailable = Boolean(gitLog) || uncommitted.total > 0;

    let baseline = {};
    try {
      baseline = JSON.parse(await fs.readFile(SYSCTL_BASELINE_FILE, 'utf8'));
    } catch { /* no baseline */ }
    const currentText = await cmd('sysctl', ['-a']);
    const current = parseSysctlOutput(currentText ?? '');

    const sysctlFiles = ['/etc/sysctl.conf'];
    for (const entry of await listDir('/etc/sysctl.d')) {
      if (entry.endsWith('.conf')) sysctlFiles.push(path.join('/etc/sysctl.d', entry));
    }
    const fileEntries = [];
    for (const filePath of sysctlFiles) {
      const text = await fs.readFile(filePath, 'utf8').catch(() => '');
      fileEntries.push(...parseSysctlFile(text, filePath));
    }
    const provenance = buildSysctlProvenanceMap(fileEntries);
    const knownKeys = new Set(Array.isArray(baseline.knownKeys) ? baseline.knownKeys : []);
    const changed = diffSysctlBaseline(baseline.values ?? baseline, current, knownKeys, provenance);
    const drift = classifySysctlDrift(changed);

    return {
      etckeeper: { available: etckeeperAvailable, timeline, uncommitted },
      sysctl: {
        baselineExists: Boolean(baseline.values ?? baseline),
        changed,
        drift,
        provenanceCount: Object.keys(provenance).length,
      },
    };
  }

  async getAuditRulesSnapshot() {
    const rulesText = await fs.readFile('/etc/audit/audit.rules', 'utf8').catch(() => '')
      + '\n' + (await Promise.all(
        (await listDir('/etc/audit/rules.d')).map(f =>
          fs.readFile(path.join('/etc/audit/rules.d', f), 'utf8').catch(() => ''))
      )).join('\n');
    const rules = parseAuditRules(rulesText);
    const summaryText = await cmd('aureport', ['-ts', 'today', '-i', '-s', '--summary']);
    const execText = await cmd('aureport', ['-x', '-ts', 'today', '--summary']);
    const eventCounts = parseAureportSummary(summaryText ?? '');
    const executables = parseAureportExecutables(execText ?? '');
    const ranked = rankRulesByFrequency(rules, eventCounts);
    const suggestions = suggestRuleReorder(ranked);
    const eventsPerSec = Object.values(eventCounts).reduce((a, b) => a + b, 0) / 86400;
    return {
      ruleCount: rules.length,
      ranked: ranked.slice(0, 15),
      executables,
      suggestions,
      overhead: estimateAuditOverhead(eventsPerSec, null),
    };
  }

  async getPerfSnapshot() {
    const perfText = await cmd('perf', ['stat', '-a', '-I', '1000', '--', 'sleep', '1'], 5000);
    const pmu = classifyPmuMetrics(parsePerfStatLine(perfText ?? ''));
    const vmstat1 = parseVmstatCounters(await readSys('/proc/vmstat'));
    await new Promise(r => setTimeout(r, 1000));
    const vmstat2 = parseVmstatCounters(await readSys('/proc/vmstat'));
    const thpRates = computeThpRates(vmstat1, vmstat2, 1);
    const thp = classifyThpActivity(thpRates);
    return { pmu, thp, perfAvailable: Boolean(perfText) };
  }

  async getTimerConflictSnapshot() {
    const listText = await cmd('systemctl', ['list-timers', '--all', '--no-pager']);
    const units = [];
    for (const line of String(listText ?? '').split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (!cols[0]?.endsWith('.timer')) continue;
      const show = await cmd('systemctl', ['show', cols[0], '--property=OnCalendar,RandomizedDelaySec,NextElapseUSecRealtime']);
      units.push(parseTimerUnitShow(show, cols[0]));
    }
    let conflicts = detectTimerOverlaps(units);
    const psi = await readPsiSnapshot();
    conflicts = correlateTimerPsi(conflicts, psi.io?.avg10);
    return { timers: units.length, conflicts, fixes: suggestTimerFixes(conflicts), psiIoAvg10: psi.io?.avg10 ?? null };
  }

  async getServiceGraphSnapshot() {
    const blameText = await cmd('systemd-analyze', ['blame', '--no-pager']);
    const blameRows = parseSystemdAnalyzeBlame(blameText ?? '');
    const blameByUnit = new Map(blameRows.map(r => [r.unit, r.durationMs]));

    const chainText = await cmd('systemd-analyze', ['critical-chain', 'graphical.target', '--no-pager']);
    const criticalChain = parseSystemdAnalyzeCriticalChain(chainText ?? '');

    const listText = await cmd('systemctl', ['list-units', '--type=service', '--all', '--no-pager', '--no-legend']);
    const units = [];
    for (const line of String(listText ?? '').split('\n').slice(0, 80)) {
      const cols = line.trim().split(/\s+/);
      if (!cols[0]) continue;
      const show = await cmd('systemctl', ['show', cols[0],
        '--property=After,Before,Requires,Wants,BindsTo,PartOf,Description,ActiveState,SubState,UnitFileState,TimeoutStartUSec,TriggeredBy']);
      const deps = parseSystemdUnitDeps(show);
      const timeoutUs = /TimeoutStartUSec=(\d+)/.exec(show ?? '');
      const socket = parseSocketActivation(show, cols[0]);
      units.push({
        name: cols[0],
        active: deps.activeState === 'active',
        durationMs: blameByUnit.get(cols[0]) ?? 0,
        timeoutStartSec: timeoutUs ? Number.parseInt(timeoutUs[1], 10) / 1_000_000 : null,
        deps,
        ...socket,
      });
    }

    const graph = buildDependencyGraph(units);
    const criticalPath = computeCriticalPath(units);
    markCriticalPathNodes(graph, criticalPath.unitNames ?? []);
    const tree = buildServiceTree(graph);
    const treeAscii = tree ? renderServiceTreeAscii(tree) : [];

    const jobsText = await cmd('systemctl', ['list-jobs', '--no-pager']);
    const stalledJobs = parseSystemdListJobs(jobsText ?? '');
    const cycles = findDependencyCycles(graph);
    const failedText = await cmd('systemctl', ['--failed', '--no-pager', '--no-legend']);
    const failed = String(failedText ?? '').split('\n').filter(Boolean).map(l => ({ name: l.split(/\s+/)[0] }));
    const issues = detectStartupDeadlocks({ failed, stalledJobs, cycles, units });

    return {
      unitCount: units.length,
      blame: blameRows.slice(0, 20),
      criticalChain,
      cycles,
      criticalPath,
      tree,
      treeAscii,
      stalledJobs,
      issues,
    };
  }

  async getNetworkDiagnosticsSnapshot() {
    const execDig = async (binary, args) => {
      const out = await cmd(binary, args, 6000);
      if (out == null) throw new Error(`${binary} failed`);
      return out;
    };

    const inodeMap = buildInodePidMap();
    const [bondTimeline, dnsCompare, listeners] = await Promise.all([
      getBondFailoverTimeline({ cmd: (b, a) => cmd(b, a) }),
      compareDnsLatency({ exec: execDig }),
      Promise.resolve(mapListeningPortsToProcesses(inodeMap)),
    ]);

    const bonds = [];
    for (const entry of await listDir('/proc/net/bonding').catch(() => [])) {
      const text = await readSys(path.join('/proc/net/bonding', entry));
      if (text) {
        const partnerMacs = parseBondPartnerMac(text);
        bonds.push(...parseBondingMii(text).map(b => ({
          ...b,
          name: entry,
          health: classifyBondHealth(b),
          partnerMacs,
        })));
      }
    }
    const tcpText = await readSys('/proc/net/tcp');
    const sockets = enrichSocketsWithPids(parseProcNetTcp(tcpText ?? ''), inodeMap);
    const aggregated = aggregateSocketStates(sockets);
    const topCloseWait = aggregated.find(r => (r.states.CLOSE_WAIT ?? 0) > 0);
    const socketPressure = classifySocketPressure(topCloseWait?.states ?? {});

    return {
      bonds: [...bonds, ...bondTimeline.bonds.map(b => ({ ...b, health: { level: 'ok', label: 'sysfs' } }))],
      bondEvents: bondTimeline.events,
      listeners: listeners.slice(0, 50),
      sockets: { aggregated: aggregated.slice(0, 15), pressure: socketPressure },
      dns: dnsCompare,
    };
  }

  async getCrashSnapshot() {
    return collectCrashSources({
      journalLines: 800,
      kernelVersion: os.release(),
      cmd: (binary, args) => cmd(binary, args),
    });
  }

  async getThermalCorrelationSnapshot() {
    const cpuCount = Math.min(os.cpus().length, 16);
    const freqSeries = [];
    const sampleRounds = 12;
    for (let round = 0; round < sampleRounds; round += 1) {
      const ts = Date.now();
      for (let i = 0; i < cpuCount; i += 1) {
        const mhz = Number.parseInt(await readSys(`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`), 10) / 1000;
        if (Number.isFinite(mhz)) freqSeries.push({ core: i, mhz, timestamp: ts });
      }
      if (round < sampleRounds - 1) await new Promise(r => setTimeout(r, 100));
    }

    const histogramsByCore = {};
    for (let i = 0; i < cpuCount; i += 1) {
      const coreSamples = freqSeries.filter(s => s.core === i);
      if (coreSamples.length) histogramsByCore[i] = buildFreqHistogram(coreSamples);
    }
    const stuck = detectStuckCoreCores(histogramsByCore);

    const tempSeries = [];
    const fanSeries = [];
    for (const entry of await listDir('/sys/class/hwmon')) {
      const base = path.join('/sys/class/hwmon', entry);
      for (const file of await listDir(base)) {
        const temp = /^temp(\d+)_input$/.exec(file);
        if (temp) {
          const c = Number.parseInt(await readSys(path.join(base, file)), 10) / 1000;
          if (Number.isFinite(c)) tempSeries.push({ zone: `${entry}:${temp[1]}`, c, timestamp: Date.now() });
        }
        const fan = /^fan(\d+)_input$/.exec(file);
        if (fan) {
          const rpm = Number.parseInt(await readSys(path.join(base, file)), 10);
          if (Number.isFinite(rpm)) fanSeries.push({ zone: `${entry}:${fan[1]}`, rpm, timestamp: Date.now() });
        }
      }
    }

    const journalText = await cmd('journalctl', [
      '-k', '--no-pager', '-n', '80', '-g', 'thermal|throttle|CPU|temperature',
      '--output=short-iso',
    ]);
    const journal = parseJournalIsoTimestamps(journalText ?? '');
    const throttle = detectThrottleFromFreqDrop(sampleFreqSeries(freqSeries, 100));
    const fanCorr = correlateFanWithTemp(tempSeries, fanSeries);

    const processes = await this.monitor.getProcesses().catch(() => []);
    const psi = await readPsiSnapshot();
    const psiPoints = Object.entries(psi)
      .filter(([, v]) => Number.isFinite(v?.avg10))
      .map(([resource, v]) => ({ timestamp: Date.now(), resource, avg10: v.avg10 }));

    const correlation = correlateThermalEvent({
      throttleAt: throttle.throttled ? throttle.at : Date.now(),
      processes: processes.slice(0, 15).map(p => ({
        pid: p.pid, comm: p.name, cpuPct: p.cpu, timestamp: Date.now(),
      })),
      journal,
      psiMemory: psi.memory?.avg10 ?? null,
      tempBefore: tempSeries[0]?.c ?? null,
      tempAfter: tempSeries.at(-1)?.c ?? null,
      fanRpmBefore: fanSeries[0]?.rpm ?? null,
      fanRpmAfter: fanSeries.at(-1)?.rpm ?? null,
    });

    const lastMhzByCore = new Map();
    for (const sample of freqSeries) lastMhzByCore.set(sample.core, sample);

    return {
      perCoreMhz: [...lastMhzByCore.values()].sort((a, b) => a.core - b.core),
      freqSeries: freqSeries.slice(-48),
      histogramsByCore,
      stuckCores: stuck,
      throttle,
      fanCorrelation: fanCorr,
      psi,
      timeline: buildThermalTimeline({ freqSeries, tempSeries, journal, psi: psiPoints }),
      lastCorrelation: correlation,
    };
  }

  async getSelfImprovementSnapshot() {
    const impactDb = await loadImpactDb(IMPACT_DB_FILE);
    const hardware = buildHardwareFingerprint();
    let currentVersion = '0.0.0';
    try {
      const pkgRaw = await fs.readFile(new URL('../../../package.json', import.meta.url), 'utf8');
      currentVersion = JSON.parse(pkgRaw).version ?? currentVersion;
    } catch { /* default */ }
    return {
      currentVersion,
      catalogUrl: DEFAULT_CATALOG_URL,
      hardware,
      impactDb: { entryCount: impactDb.entries?.length ?? 0 },
      samplePrediction: predictImpact(impactDb, { optimisationId: 'balanced-profile', hardware }),
    };
  }

  async getPluginSnapshot() {
    const [loaded, pollResults, installed, catalog] = await Promise.all([
      this.plugins.loadPlugins(),
      this.plugins.pollAll({ monitor: this.monitor }),
      this.pluginRepo.listInstalled(),
      this.pluginRepo.fetchCatalog(),
    ]);
    return {
      loaded: loaded.map(p => ({ name: p.name, version: p.version })),
      pollResults,
      installed,
      catalog: catalog.plugins?.slice(0, 20) ?? [],
      catalogOffline: Boolean(catalog.offline),
    };
  }

  async fetchPluginCatalog(query = '') {
    return this.pluginRepo.fetchCatalog({ query });
  }

  async installPlugin({ id, url, sha256, capabilities }) {
    if (!id || !url) return { success: false, error: 'id and url required' };
    const safeUrl = String(url).trim();
    if (!/^https:\/\//i.test(safeUrl)) return { success: false, error: 'HTTPS URL required' };
    return this.pluginRepo.installFromUrl({ id, url: safeUrl, sha256, capabilities });
  }

  async removePlugin(id) {
    if (!id || typeof id !== 'string') return { success: false, error: 'Invalid plugin id' };
    return this.pluginRepo.removePlugin(id.trim());
  }

  async saveSysctlBaseline() {
    const currentText = await cmd('sysctl', ['-a']);
    const values = parseSysctlOutput(currentText ?? '');
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(SYSCTL_BASELINE_FILE, JSON.stringify({ savedAt: Date.now(), values }, null, 2));
    return { saved: Object.keys(values).length };
  }

  async runBpftraceScript(scriptId, durationSec = 30) {
    const script = BPFTRACE_SCRIPTS.find(s => s.id === scriptId);
    if (!script) return { success: false, error: 'Unknown script' };
    const out = await cmd('timeout', [String(durationSec), 'bpftrace', '-e', script.script], (durationSec + 5) * 1000);
    return { success: Boolean(out), output: out?.slice(0, 32_000) ?? null, script: script.id };
  }

  async checkForUpdates(currentVersion) {
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', 'https://api.github.com/repos/performance-mode-manager/performance-mode-manager/releases/latest'], { timeout: 10_000 });
      const release = parseGitHubRelease(stdout);
      return { ...release, updateAvailable: compareVersions(currentVersion, release.version) > 0 };
    } catch (error) {
      return { available: false, error: error.message };
    }
  }

  async recordOptimisationImpact(entry) {
    const db = await loadImpactDb(IMPACT_DB_FILE);
    const next = recordImpactEntry(db, entry);
    await saveImpactDb(next, IMPACT_DB_FILE);
    return { saved: true, entryCount: next.entries?.length ?? 0 };
  }

  async exportCommunityImpact(optIn = false) {
    const db = await loadImpactDb(IMPACT_DB_FILE);
    return buildCommunityExportPayload(db, { optIn: Boolean(optIn) });
  }
}

export default new CodexDiagnosticsService();