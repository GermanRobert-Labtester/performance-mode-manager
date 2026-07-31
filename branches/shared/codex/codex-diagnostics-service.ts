// Unified Codex diagnostics orchestrator — immediate deep system diagnostics.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { readSys } from '../sys-read.js';
import { mapWithConcurrency, DEFAULT_IO_CONCURRENCY } from '../async-pool.js';
import defaultMonitor from '../monitoring/monitor-service.js';
import type { MonitorProcess } from '../monitoring/monitor-service.js';
import pluginHost from './plugin-host.js';
import type { LoadedPlugin } from './plugin-host.js';
import { BPFTRACE_SCRIPTS } from './bpftrace-library.js';
import { DEFAULT_CATALOG_URL } from './plugin-catalog.js';
import {
  appendClockHistory, buildClockSparkline, classifyClockOffset,
  parseChronycActivity, parseChronycTracking,
  type ClockHistorySample,
} from './clock-intelligence.js';
import { parseSysctlOutput } from './config-drift-intelligence.js';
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
import { parsePsiPressure } from './network-diagnostics-intelligence.js';
import { collectCrashSources } from './crash-intelligence.js';
import {
  buildAnsiblePlaybook, buildShellExport, compareVersions, parseGitHubRelease, serializeAnsiblePlaybookYaml,
} from './self-improvement-intelligence.js';
import {
  IMPACT_DB_FILE, buildCommunityExportPayload, buildHardwareFingerprint, loadImpactDb, predictImpact,
  recordImpactEntry, saveImpactDb,
  type ImpactEntryInput,
} from './impact-database.js';
import pluginService from './plugin-service.js';
import type { CatalogPlugin } from './plugin-catalog.js';
import type { InstalledPlugin, PluginInstallRequest } from './plugin-service.js';
import linuxSurface from '../monitoring/linux-surface-service.js';
import linuxWide from '../monitoring/linux-wide-service.js';
import { getLinuxDeepSnapshot } from '../linux-deep/index.js';
import { getLinuxV3Snapshot } from '../linux-v3/index.js';
import { getLinuxV4Snapshot } from '../linux-v4/index.js';
import { getLinuxV5Snapshot } from '../linux-v5/index.js';
import { getLinuxV6Snapshot } from '../linux-v6/index.js';
import { getLinuxV7Snapshot } from '../linux-v7/index.js';
import { collectSensorSnapshot } from './codex-sensor-snapshot.js';
import { collectResourceLimitSnapshot } from './codex-resource-snapshot.js';
import { collectThermalCorrelationSnapshot } from './codex-thermal-snapshot.js';
import { collectServiceGraphSnapshot } from './codex-service-graph-snapshot.js';
import { collectNetworkDiagnosticsSnapshot } from './codex-network-snapshot.js';
import { collectConfigDriftSnapshot } from './codex-config-drift-snapshot.js';

interface CodexServiceDeps {
  readonly monitor?: CodexMonitor;
  readonly plugins?: PluginHostDependency;
  readonly pluginRepo?: PluginRepositoryDependency;
}

interface CodexProcess extends MonitorProcess {
  readonly systemdUnit?: string;
}

interface CodexMonitor {
  getProcesses(): Promise<CodexProcess[]>;
}

interface PluginHostDependency {
  loadPlugins(): Promise<readonly Pick<LoadedPlugin, 'name' | 'version'>[]>;
  pollAll(hostDeps?: Readonly<Record<string, unknown>>): Promise<unknown>;
}

interface PluginCatalogResult {
  readonly plugins?: readonly CatalogPlugin[] | readonly Record<string, unknown>[];
  readonly offline?: boolean;
  readonly error?: string;
}

interface PluginRepositoryDependency {
  listInstalled(): Promise<readonly InstalledPlugin[] | readonly Record<string, unknown>[]>;
  fetchCatalog(options?: { readonly query?: string; readonly distro?: string }): Promise<PluginCatalogResult>;
  installFromUrl?(request: PluginInstallRequest): Promise<unknown>;
  removePlugin?(id: string): Promise<unknown>;
}

export type PluginMutationResult =
  | { readonly success: true; readonly id?: string; readonly file?: string; readonly sha256?: string }
  | { readonly success: false; readonly error: string };

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CLOCK_HISTORY_FILE = path.join(CONFIG_DIR, 'clock-history.json');
const SYSCTL_BASELINE_FILE = path.join(CONFIG_DIR, 'sysctl-baseline.json');
const SENSOR_ALIASES_FILE = path.join(CONFIG_DIR, 'sensor_aliases.toml');
const FD_HISTORY_FILE = path.join(CONFIG_DIR, 'fd-history.json');

const SYSTEMD_LIMIT_PROPS = [
  'LimitNOFILE', 'LimitNPROC', 'LimitCORE', 'LimitSTACK', 'LimitRSS', 'LimitAS', 'LimitMEMLOCK', 'LimitRTTIME',
].join(',');

async function readPsiSnapshot() {
  const [cpu, memory, io] = await Promise.all([
    readSys('/proc/pressure/cpu'),
    readSys('/proc/pressure/memory'),
    readSys('/proc/pressure/io'),
  ]);
  return {
    cpu: parsePsiPressure(cpu ?? '', 'cpu'),
    memory: parsePsiPressure(memory ?? '', 'memory'),
    io: parsePsiPressure(io ?? '', 'io'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizePluginMutationResult(value: unknown): PluginMutationResult {
  if (!isRecord(value)) return { success: false, error: 'Plugin repository returned an invalid response' };
  if (value.success === true) {
    return {
      success: true,
      ...(typeof value.id === 'string' ? { id: value.id } : {}),
      ...(typeof value.file === 'string' ? { file: value.file } : {}),
      ...(typeof value.sha256 === 'string' ? { sha256: value.sha256 } : {}),
    };
  }
  return {
    success: false,
    error: typeof value.error === 'string' && value.error.length > 0
      ? value.error
      : 'Plugin repository operation failed',
  };
}

async function cmd(binary: string, args: readonly string[] = [], timeout = 12_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export class CodexDiagnosticsService {
  monitor: CodexMonitor;
  plugins: PluginHostDependency;
  pluginRepo: PluginRepositoryDependency;

  constructor({ monitor = defaultMonitor, plugins = pluginHost, pluginRepo = pluginService }: CodexServiceDeps = {}) {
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

    const ansibleOptimisations = configDrift.sysctl.changed
      .filter((change) => change.after != null && !change.expected)
      .slice(0, 12)
      .map((change) => ({
        type: 'sysctl',
        key: change.key,
        value: change.after,
        description: `Restore ${change.key}`,
      }));
    const ansiblePlaybook = buildAnsiblePlaybook(ansibleOptimisations);

    const shellOptimisations = [
      ...ansibleOptimisations,
      ...resourceLimits.fdAlerts.slice(0, 5).map((alert) => ({
        type: 'comment',
        description: alert.remediation.hint ?? `Review FD usage for PID ${alert.pid}`,
      })),
    ];

    return {
      timestamp: Date.now(),
      psi: resourceLimits.psi ?? thermal.psi,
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
    return collectSensorSnapshot({ sensorAliasesFile: SENSOR_ALIASES_FILE, cmd });
  }

  async getClockSnapshot() {
    const trackingText = await cmd('chronyc', ['tracking']);
    const activityText = await cmd('chronyc', ['activity']);
    const tracking = parseChronycTracking(trackingText ?? '');
    const activity = parseChronycActivity(activityText ?? '');
    const classification = classifyClockOffset(tracking.offsetMs);
    let history: ClockHistorySample[] = [];
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(CLOCK_HISTORY_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        history = parsed.flatMap((row): ClockHistorySample[] => {
          if (!isRecord(row)) return [];
          const offsetMs = finiteNumber(row.offsetMs);
          const timestamp = finiteNumber(row.timestamp);
          return offsetMs === null || timestamp === null ? [] : [{ offsetMs, timestamp }];
        }).slice(-288);
      }
    } catch { /* empty */ }
    if (typeof tracking.offsetMs === 'number' && Number.isFinite(tracking.offsetMs)) {
      history = appendClockHistory(history, { offsetMs: tracking.offsetMs, timestamp: Date.now() });
      await fs.mkdir(CONFIG_DIR, { recursive: true });
      await fs.writeFile(CLOCK_HISTORY_FILE, JSON.stringify(history.slice(-288)));
    }
    const recommendations: string[] = [];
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
    return collectResourceLimitSnapshot({
      processes,
      configDir: CONFIG_DIR,
      fdHistoryFile: FD_HISTORY_FILE,
      systemdLimitProps: SYSTEMD_LIMIT_PROPS,
      cmd,
    });
  }

  async getConfigDriftSnapshot() {
    return collectConfigDriftSnapshot({ cmd, sysctlBaselineFile: SYSCTL_BASELINE_FILE });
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
    const timerNames = String(listText ?? '').split('\n').slice(1)
      .map(line => line.trim().split(/\s+/)[0])
      .filter((name): name is string => Boolean(name?.endsWith('.timer')));
    // Same shape as the service graph above: one spawn per timer, independent.
    const units = await mapWithConcurrency(timerNames, DEFAULT_IO_CONCURRENCY, async name => {
      const show = await cmd('systemctl', ['show', name, '--property=OnCalendar,RandomizedDelaySec,NextElapseUSecRealtime']);
      return parseTimerUnitShow(show, name);
    });
    let conflicts = detectTimerOverlaps(units);
    const psi = await readPsiSnapshot();
    conflicts = correlateTimerPsi(conflicts, psi.io.avg10);
    return { timers: units.length, conflicts, fixes: suggestTimerFixes(conflicts), psiIoAvg10: psi.io.avg10 };
  }

  async getServiceGraphSnapshot() {
    return collectServiceGraphSnapshot(cmd);
  }

  async getNetworkDiagnosticsSnapshot() {
    return collectNetworkDiagnosticsSnapshot(cmd);
  }

  async getCrashSnapshot() {
    return collectCrashSources({
      journalLines: 800,
      kernelVersion: os.release(),
      cmd: (binary: string, args: readonly string[]) => cmd(binary, args),
    });
  }

  async getThermalCorrelationSnapshot() {
    return collectThermalCorrelationSnapshot({
      cmd,
      getProcesses: () => this.monitor.getProcesses(),
    });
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
      loaded: loaded.map((plugin) => ({ name: plugin.name, version: plugin.version })),
      pollResults,
      installed,
      catalog: catalog.plugins?.slice(0, 20) ?? [],
      catalogOffline: Boolean(catalog.offline),
    };
  }

  async fetchPluginCatalog(query: string = ''): Promise<unknown> {
    return this.pluginRepo.fetchCatalog({ query });
  }

  async installPlugin(opts: unknown = {}): Promise<PluginMutationResult> {
    if (!isRecord(opts) || typeof opts.id !== 'string' || typeof opts.url !== 'string') {
      return { success: false, error: 'id and url required' };
    }
    if (!this.pluginRepo.installFromUrl) return { success: false, error: 'Plugin installation unavailable' };
    const safeUrl = opts.url.trim();
    if (!/^https:\/\//i.test(safeUrl)) return { success: false, error: 'HTTPS URL required' };
    if (typeof opts.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(opts.sha256)) {
      return { success: false, error: 'SHA-256 integrity hash is required for remote plugin install' };
    }
    const request: PluginInstallRequest = {
      id: opts.id,
      url: safeUrl,
      ...(typeof opts.sha256 === 'string' ? { sha256: opts.sha256 } : {}),
      ...(Array.isArray(opts.capabilities)
        ? { capabilities: opts.capabilities.filter((item): item is string => typeof item === 'string') }
        : {}),
    };
    return normalizePluginMutationResult(await this.pluginRepo.installFromUrl(request));
  }

  async removePlugin(id: string): Promise<PluginMutationResult> {
    if (!id || typeof id !== 'string') return { success: false, error: 'Invalid plugin id' };
    if (!this.pluginRepo.removePlugin) return { success: false, error: 'Plugin removal unavailable' };
    return normalizePluginMutationResult(await this.pluginRepo.removePlugin(id.trim()));
  }

  async saveSysctlBaseline(): Promise<Record<string, unknown>> {
    const currentText = await cmd('sysctl', ['-a']);
    const values = parseSysctlOutput(currentText ?? '');
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(SYSCTL_BASELINE_FILE, JSON.stringify({ savedAt: Date.now(), values }, null, 2));
    return { saved: Object.keys(values).length };
  }

  async runBpftraceScript(scriptId: string, durationSec: number = 30): Promise<Record<string, unknown>> {
    const script = BPFTRACE_SCRIPTS.find(s => s.id === scriptId);
    if (!script) return { success: false, error: 'Unknown script' };
    const out = await cmd('timeout', [String(durationSec), 'bpftrace', '-e', script.script], (durationSec + 5) * 1000);
    return { success: Boolean(out), output: out?.slice(0, 32_000) ?? null, script: script.id };
  }

  async checkForUpdates(currentVersion: string): Promise<Record<string, unknown>> {
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', 'https://api.github.com/repos/performance-mode-manager/performance-mode-manager/releases/latest'], { timeout: 10_000 });
      const release = parseGitHubRelease(stdout);
      return { ...release, updateAvailable: compareVersions(currentVersion, release.version) > 0 };
    } catch (error: unknown) {
      return { available: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async recordOptimisationImpact(entry: ImpactEntryInput): Promise<unknown> {
    const db = await loadImpactDb(IMPACT_DB_FILE);
    const next = recordImpactEntry(db, entry);
    await saveImpactDb(next, IMPACT_DB_FILE);
    return { saved: true, entryCount: next.entries?.length ?? 0 };
  }

  async exportCommunityImpact(optIn: boolean = false): Promise<unknown> {
    const db = await loadImpactDb(IMPACT_DB_FILE);
    return buildCommunityExportPayload(db, { optIn: Boolean(optIn) });
  }
}

export default new CodexDiagnosticsService();
