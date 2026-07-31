// Desktop stability, responsiveness, and deep power orchestration.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import kernelTuning from './kernel-tuning-service.js';
import monitor from './monitor-service.js';
import {
  WATCHDOG_SYSCTLS,
  PANIC_SYSCTLS,
  SCHEDULER_PRESETS,
  PRIORITY_RULES,
  parseSysctlValue,
  recommendWatchdogProfile,
  parseOomJournalLine,
  parseHungTaskLine,
  parseKdumpStatus,
  parseProcIonice,
  parseIoniceCommandOutput,
  matchPriorityRule,
  analyzeProcessPriorities,
  parseCpuidleStates,
  analyzeCstateGap,
  parseProcInterrupts,
  rankWakeupSources,
  detectPowerDaemonConflicts,
  parseSystemConfWatchdog,
  recommendSystemdWatchdog,
  classifySchedulerImplementation,
  type CpuidleStateInput,
  type HungTaskEvent,
  type OomJournalEvent,
  type PowerDaemonService,
  type ProcInterrupt,
} from './desktop-stability-intelligence.js';
import {
  analyzeCompositorHealth,
  type KwinWarning,
} from './kwin-compositor-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { parseMemoryPsi, classifyMemoryPressure } from './memory-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

export type StabilityWorkload = 'desktop' | 'audio' | 'realtime' | 'database' | 'vm' | 'server';

interface MonitorProcess {
  readonly pid: number;
  readonly name: string;
  readonly nice: number | null;
  readonly cpu: number;
}

interface StabilityOptions {
  readonly workload?: StabilityWorkload;
  readonly services?: unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function normalizeProcesses(value: unknown): MonitorProcess[] {
  if (!Array.isArray(value)) return [];
  const processes: MonitorProcess[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    const pid = finiteNumber(row.pid);
    const name = typeof row.name === 'string' ? row.name : '';
    if (pid == null || !Number.isSafeInteger(pid) || pid <= 0 || !name) continue;
    processes.push({
      pid,
      name,
      nice: finiteNumber(row.nice),
      cpu: finiteNumber(row.cpu) ?? 0,
    });
  }
  return processes;
}

export function normalizeServices(value: unknown): PowerDaemonService[] {
  if (!Array.isArray(value)) return [];
  const services: PowerDaemonService[] = [];
  for (const row of value) {
    if (!isRecord(row) || typeof row.name !== 'string') continue;
    services.push({ name: row.name, active: row.active === true });
  }
  return services;
}

export function normalizeOptions(value: unknown): StabilityOptions {
  if (!isRecord(value)) return {};
  const workload = value.workload;
  const knownWorkloads: readonly StabilityWorkload[] = ['audio', 'realtime', 'database', 'vm', 'server'];
  const normalizedWorkload: StabilityWorkload = knownWorkloads.includes(workload as StabilityWorkload)
    ? workload as StabilityWorkload
    : 'desktop';
  return {
    workload: normalizedWorkload,
    ...(Array.isArray(value.services) ? { services: value.services } : {}),
  };
}

export async function runCmd(binary: string, args: readonly string[], timeout: number = 15_000): Promise<string> {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8',
  });
  return `${stdout}\n${stderr}`;
}

export async function readSysctl(filePath: string): Promise<number | string | null> {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return parseSysctlValue(await fs.readFile(safe, 'utf8'));
  } catch {
    return null;
  }
}

export async function readIonicePriority(pid: number): Promise<string | null> {
  try {
    const state = parseIoniceCommandOutput(await runCmd('ionice', ['-p', String(pid)], 3000));
    return state.raw == null ? null : String(state.raw);
  } catch {
    return null;
  }
}

export class DesktopStabilityCore {
  async getWatchdogPanel(workload: StabilityWorkload = 'desktop') {
    const timestamp = Date.now();
    const values = [];
    for (const row of WATCHDOG_SYSCTLS) {
      values.push({ ...row, current: await readSysctl(row.path) });
    }
    const hardware = {
      devWatchdog: await fs.access('/dev/watchdog').then(() => true).catch(() => false),
      sp5100Loaded: (await runCmd('lsmod', [], 5000).catch(() => '')).includes('sp5100_tco'),
    };
    const systemConf = parseSystemConfWatchdog(
      await fs.readFile('/etc/systemd/system.conf', 'utf8').catch(() => ''),
    );
    return {
      timestamp,
      values,
      recommendations: recommendWatchdogProfile(workload),
      hardware,
      systemd: { ...systemConf, recommended: recommendSystemdWatchdog(workload) },
      workload,
    };
  }
  async getPanicKdump() {
    const timestamp = Date.now();
    const panic = [];
    for (const row of PANIC_SYSCTLS) {
      panic.push({ ...row, current: await readSysctl(row.path) });
    }
    let kdump = { operational: false, raw: 'kdumpctl not available' };
    if (await commandAvailable('kdumpctl')) {
      try {
        kdump = parseKdumpStatus(await runCmd('kdumpctl', ['status'], 10_000));
      } catch (error) {
        kdump = { operational: false, raw: sanitizeErrorMessage(error) };
      }
    }
    return { timestamp, panic, kdump };
  }
  async getOomHistory() {
    const timestamp = Date.now();
    const events: OomJournalEvent[] = [];
    let psi: ReturnType<typeof classifyMemoryPressure> | null = null;
    try {
      const psiText = await fs.readFile('/proc/pressure/memory', 'utf8');
      psi = classifyMemoryPressure(parseMemoryPsi(psiText));
    } catch {
      psi = null;
    }
    try {
      const text = await runCmd(
        'journalctl',
        ['-k', '--no-pager', '-g', 'Killed process', '-n', '30', '--since', '30 days ago'],
        20_000,
      );
      for (const line of text.split('\n')) {
        const event = parseOomJournalLine(line);
        if (event) events.push(event);
      }
    } catch {
      // journal unreadable
    }
    return {
      timestamp,
      events,
      psi,
      suggestion: events.length
        ? 'Correlate OOM with PSI — gradual pressure suggests zram/swap tuning; spikes suggest a leak.'
        : null,
    };
  }
  async getHungTasks() {
    const timestamp = Date.now();
    const tasks: HungTaskEvent[] = [];
    try {
      const text = await runCmd(
        'journalctl',
        ['-k', '--no-pager', '-g', 'blocked for more than', '-n', '20'],
        15_000,
      );
      for (const line of text.split('\n')) {
        const task = parseHungTaskLine(line);
        if (task) tasks.push(task);
      }
    } catch {
      // journal unreadable
    }
    return {
      timestamp,
      tasks,
      timeoutSecs: await readSysctl('/proc/sys/kernel/hung_task_timeout_secs'),
      note: 'Hung tasks in D-state often trace to storage, NFS, or driver I/O (e.g. i2c_designware).',
    };
  }
  async getSchedulerDashboard() {
    const timestamp = Date.now();
    const [tunables, kernel] = await Promise.all([
      kernelTuning.readSchedulerTunables(),
      kernelTuning.readKernelConfig(),
    ]);
    return {
      timestamp,
      tunables,
      presets: SCHEDULER_PRESETS,
      scheduler: classifySchedulerImplementation(os.release()),
      kernelConfigAvailable: kernel.available,
    };
  }
}
