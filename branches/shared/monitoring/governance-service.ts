// Process governance, Flatpak sandboxes, security-performance reads.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import defaultMonitor from './monitor-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  parseProcIo,
  parseProcStatusSwitches,
  rankProcessesByImpact,
  parseFlatpakListLine,
  aggregateFlatpakSandboxMetrics,
} from './process-governance-intelligence.js';
import {
  parseAuditdActive,
  parseAuditdProcessStats,
  countSelinuxDenials,
  classifyAuditOverhead,
  classifySelinuxOverhead,
  parseSelinuxEnforce,
} from './security-performance-intelligence.js';
import cgroupLimits from '../tuning/cgroup-limits-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { ProcessImpactMetrics } from './process-governance-intelligence.js';

interface MonitorContract {
  sampleProcesses(): Promise<unknown>;
}

interface GovernanceProcess extends ProcessImpactMetrics {
  pid: number;
  name?: string;
  rss?: number;
  [key: string]: unknown;
}

interface FlatpakApp {
  readonly appId: string | null;
  readonly installation: string | null;
  readonly active: boolean;
}

interface FlatpakInstance {
  readonly appId: string;
  readonly pid: number;
}

interface CgroupUsage {
  readonly path: string;
  readonly memoryBytes: number;
  readonly cpuUsageUsec: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeProcess(value: unknown): GovernanceProcess | null {
  if (!isRecord(value)) return null;
  const pid = finiteNumber(value.pid);
  if (pid == null || !Number.isInteger(pid) || pid <= 1) return null;
  const process: GovernanceProcess = { pid };
  if (typeof value.name === 'string') process.name = value.name;
  for (const key of ['cpu', 'rss', 'rssBytes', 'readBytes', 'writeBytes', 'voluntaryCtxt', 'nonvoluntaryCtxt'] as const) {
    const number = finiteNumber(value[key]);
    if (number != null) process[key] = number;
  }
  return process;
}

function errorStdout(error: unknown): string | null {
  return isRecord(error) && typeof error.stdout === 'string' ? error.stdout : null;
}

async function readProcFile(pid: number, name: string): Promise<string> {
  const filePath = `/proc/${pid}/${name}`;
  assertSafeSystemPath(filePath, { forWrite: false });
  return fs.readFile(filePath, 'utf8');
}

async function commandOutput(binary: string, args: readonly string[], timeout = 15_000): Promise<string> {
  const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

export class GovernanceService {
  private readonly monitor: MonitorContract;
  private readonly processMetricsPrev: Map<number, ReturnType<typeof parseProcStatusSwitches>>;
  private processMetricsPrevAt: number;

  constructor({ monitor = defaultMonitor }: { monitor?: MonitorContract } = {}) {
    this.monitor = monitor;
    this.processMetricsPrev = new Map();
    this.processMetricsPrevAt = 0;
  }

  async enrichProcess(proc: GovernanceProcess) {
    const pid = proc.pid;
    try {
      const [ioText, statusText] = await Promise.all([
        readProcFile(pid, 'io').catch(() => ''),
        readProcFile(pid, 'status').catch(() => ''),
      ]);
      const io = parseProcIo(ioText);
      const switches = parseProcStatusSwitches(statusText);
      const prev = this.processMetricsPrev.get(pid);
      const now = Date.now();
      const elapsedSec = prev && this.processMetricsPrevAt > 0
        ? Math.max(0.001, (now - this.processMetricsPrevAt) / 1000)
        : null;
      const ctxtDelta = prev && elapsedSec
        ? {
          voluntary: Math.max(0, switches.voluntary - prev.voluntary),
          nonvoluntary: Math.max(0, switches.nonvoluntary - prev.nonvoluntary),
        }
        : { voluntary: 0, nonvoluntary: 0 };
      this.processMetricsPrev.set(pid, switches);
      const limits = await cgroupLimits.readProcessLimits(pid);
      return {
        ...proc,
        readBytes: io.readBytes,
        writeBytes: io.writeBytes,
        voluntaryCtxt: switches.voluntary,
        nonvoluntaryCtxt: switches.nonvoluntary,
        ctxtPerSec: elapsedSec
          ? (ctxtDelta.voluntary + ctxtDelta.nonvoluntary) / elapsedSec
          : 0,
        nonvoluntaryPerSec: elapsedSec ? ctxtDelta.nonvoluntary / elapsedSec : 0,
        rssBytes: proc.rss ?? 0,
        limits,
      };
    } catch {
      return { ...proc, rssBytes: proc.rss ?? 0 };
    }
  }

  async getProcessImpactRanking({ limit = 30 }: { limit?: number } = {}) {
    const timestamp = Date.now();
    const baseValue: unknown = await this.monitor.sampleProcesses();
    const base = Array.isArray(baseValue)
      ? baseValue.map(normalizeProcess).filter((process): process is GovernanceProcess => process !== null)
      : [];
    const sample = await Promise.all(base.slice(0, 120).map(proc => this.enrichProcess(proc)));
    this.processMetricsPrevAt = timestamp;
    const boundedLimit = Number.isFinite(limit) ? Math.min(120, Math.max(1, Math.floor(limit))) : 30;
    const ranked = rankProcessesByImpact(sample).slice(0, boundedLimit);
    const hiddenTax = ranked.filter(row => row.hiddenTax).slice(0, 10);
    return { timestamp, ranked, hiddenTax };
  }

  async listFlatpakApps(): Promise<FlatpakApp[]> {
    if (!await commandAvailable('flatpak')) return [];
    try {
      const output = await commandOutput('flatpak', [
        'list', '--app', '--columns=application,installation,active',
      ]);
      return output.trim().split('\n')
        .map(parseFlatpakListLine)
        .filter((app): app is FlatpakApp => app !== null);
    } catch (error) {
      logWarn('flatpak list failed:', sanitizeErrorMessage(error));
      return [];
    }
  }

  async findFlatpakRunningInstances(): Promise<FlatpakInstance[]> {
    if (!await commandAvailable('flatpak')) return [];
    try {
      const output = await commandOutput('flatpak', ['ps', '--columns=application,pid']);
      return output.trim().split('\n').slice(1).map(line => {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 2) return null;
        const pid = Number.parseInt(cols[cols.length - 1], 10);
        return Number.isFinite(pid) ? { appId: cols[0], pid } : null;
      }).filter((instance): instance is FlatpakInstance => instance !== null);
    } catch {
      return [];
    }
  }

  async readCgroupUsageForPid(pid: number): Promise<CgroupUsage | null> {
    try {
      const cgroupText = await readProcFile(pid, 'cgroup');
      const line = cgroupText.split('\n').find(row => row.startsWith('0:'));
      const cgroupRel = line?.split(':')?.[2]?.trim();
      if (!cgroupRel) return null;
      const base = `/sys/fs/cgroup${cgroupRel}`;
      assertSafeSystemPath(base, { forWrite: false });
      const [mem, cpuStat] = await Promise.all([
        fs.readFile(`${base}/memory.current`, 'utf8').catch(() => '0'),
        fs.readFile(`${base}/cpu.stat`, 'utf8').catch(() => ''),
      ]);
      const usage = /usage_usec\s+(\d+)/.exec(cpuStat);
      return {
        path: base,
        memoryBytes: Number.parseInt(mem, 10) || 0,
        cpuUsageUsec: usage ? Number.parseInt(usage[1], 10) : 0,
      };
    } catch {
      return null;
    }
  }

  async getFlatpakSandboxMetrics() {
    const timestamp = Date.now();
    const [apps, instances] = await Promise.all([
      this.listFlatpakApps(),
      this.findFlatpakRunningInstances(),
    ]);
    const byApp = new Map<string, {
      appId: string;
      pids: number[];
      memoryBytes: number;
      cpuUsageUsec: number;
    }>();
    for (const instance of instances) {
      const usage = await this.readCgroupUsageForPid(instance.pid);
      const entry = byApp.get(instance.appId) ?? {
        appId: instance.appId,
        pids: [],
        memoryBytes: 0,
        cpuUsageUsec: 0,
      };
      entry.pids.push(instance.pid);
      entry.memoryBytes += usage?.memoryBytes ?? 0;
      entry.cpuUsageUsec += usage?.cpuUsageUsec ?? 0;
      byApp.set(instance.appId, entry);
    }
    const sandboxes = aggregateFlatpakSandboxMetrics([...byApp.values()]);
    return { timestamp, installed: apps, running: sandboxes };
  }

  async getSecurityPerformance() {
    const timestamp = Date.now();
    let audit: {
      active: boolean;
      enabled: boolean;
      cpuPercent: number | null;
      memPercent: number | null;
    } = { active: false, enabled: false, cpuPercent: null, memPercent: null };
    if (await commandAvailable('systemctl')) {
      try {
        const status = await commandOutput('systemctl', ['status', 'auditd', '--no-pager'], 8000);
        audit = { ...audit, ...parseAuditdActive(status) };
      } catch (error) {
        const stdout = errorStdout(error);
        audit.active = stdout ? parseAuditdActive(stdout).active : false;
      }
    }
    if (audit.active && await commandAvailable('ps')) {
      try {
        const ps = await commandOutput('ps', ['-C', 'auditd', '-o', '%cpu,%mem', '--no-headers']);
        audit = { ...audit, ...parseAuditdProcessStats(ps) };
      } catch {
        // ps stats optional.
      }
    }
    const auditAssessment = classifyAuditOverhead({
      active: audit.active,
      cpuPercent: audit.cpuPercent,
      rulesHint: 'Fedora ships a broader audit rule set than many distros — trim duplicate watches if overhead is high.',
    });

    const selinux: {
      mode: 'enforcing' | 'permissive' | 'unknown';
      denialsPerHour: number;
      denials: number;
    } = { mode: 'unknown', denialsPerHour: 0, denials: 0 };
    try {
      const enforce = await fs.readFile('/sys/fs/selinux/enforce', 'utf8');
      selinux.mode = parseSelinuxEnforce(enforce);
    } catch {
      // SELinux may be absent.
    }
    if (await commandAvailable('journalctl')) {
      try {
        const journal = await commandOutput('journalctl', [
          '--since', '60 min ago', '-g', 'avc: denied', '--no-pager', '-q',
        ], 20_000);
        const counts = countSelinuxDenials(journal, 60);
        selinux.denials = counts.denials;
        selinux.denialsPerHour = counts.perHour;
      } catch {
        // journal access may be restricted.
      }
    }
    const selinuxAssessment = classifySelinuxOverhead({
      denialsPerHour: selinux.denialsPerHour,
      enforcing: selinux.mode === 'enforcing',
    });

    return {
      timestamp,
      audit: { ...audit, assessment: auditAssessment },
      selinux: { ...selinux, assessment: selinuxAssessment },
    };
  }

  async getGovernanceSnapshot() {
    const [processes, flatpak, security] = await Promise.all([
      this.getProcessImpactRanking(),
      this.getFlatpakSandboxMetrics(),
      this.getSecurityPerformance(),
    ]);
    return { timestamp: Date.now(), processes, flatpak, security };
  }
}

export default new GovernanceService();
