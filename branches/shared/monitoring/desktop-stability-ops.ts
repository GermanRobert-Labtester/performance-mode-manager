// Split ops continuation.
import { DesktopStabilityCore, normalizeProcesses, normalizeServices, normalizeOptions, runCmd, readIonicePriority } from './desktop-stability-core.js';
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

export class DesktopStabilityOps extends DesktopStabilityCore {
  async getPriorityAudit() {
    const timestamp = Date.now();
    const rawProcesses: unknown = await monitor.getProcesses();
    const processes = normalizeProcesses(rawProcesses).slice(0, 40);
    const ioniceAvailable = await commandAvailable('ionice');
    const enriched = [];
    for (const process of processes) {
      const ioPriority = ioniceAvailable && matchPriorityRule(process.name)
        ? await readIonicePriority(process.pid)
        : null;
      enriched.push({
        ...process,
        ioPriority,
        ionice: parseProcIonice(process.pid, ioPriority),
      });
    }
    const audited = analyzeProcessPriorities(enriched);
    const highCpu = enriched.filter(process => process.cpu >= 40).slice(0, 8);
    return {
      timestamp,
      rules: PRIORITY_RULES,
      audited,
      highCpu,
      cpulimitAvailable: await commandAvailable('cpulimit'),
      ioniceAvailable,
    };
  }
  async getCstateAnalysis() {
    const timestamp = Date.now();
    const states: CpuidleStateInput[] = [];
    try {
      const cpu0 = '/sys/devices/system/cpu/cpu0/cpuidle';
      const stateDirs = await fs.readdir(cpu0).catch(() => []);
      for (const dir of stateDirs.filter(entry => entry.startsWith('state'))) {
        const base = `${cpu0}/${dir}`;
        const [name, time] = await Promise.all([
          fs.readFile(`${base}/name`, 'utf8').catch(() => dir),
          fs.readFile(`${base}/time`, 'utf8').catch(() => '0'),
        ]);
        const timeUs = Number.parseInt(time.trim(), 10);
        states.push({ name: name.trim(), timeUs: Number.isFinite(timeUs) && timeUs >= 0 ? timeUs : 0 });
      }
    } catch {
      // cpuidle unreadable
    }
    const parsed = parseCpuidleStates(states);
    const analysis = analyzeCstateGap(parsed);
    return { timestamp, states: parsed, analysis };
  }
  async getWakeupSources() {
    const timestamp = Date.now();
    let interrupts: ProcInterrupt[] = [];
    try {
      interrupts = parseProcInterrupts(await fs.readFile('/proc/interrupts', 'utf8'));
    } catch {
      interrupts = [];
    }
    const i2cNoise = interrupts.filter(row => /i2c|amd|xhci/i.test(row.label)).slice(0, 5);
    return { timestamp, top: rankWakeupSources(interrupts), i2cNoise };
  }
  async getPowerConflictAudit(services: unknown = null) {
    const timestamp = Date.now();
    const rawServices: unknown = services ?? await monitor.getServices();
    const audit = detectPowerDaemonConflicts(normalizeServices(rawServices));
    return {
      timestamp,
      ...audit,
      comparison: [
        { tool: 'TLP', focus: 'Laptop battery, USB/PCIe ASPM' },
        { tool: 'auto-cpufreq', focus: 'Governor automation, disables PPD' },
        { tool: 'power-profiles-daemon', focus: 'GNOME/KDE profile integration' },
        { tool: 'Performance Mode Manager', focus: 'Profile-based tuning via this app' },
      ],
    };
  }
  async getCompositorInputHints() {
    const timestamp = Date.now();
    const wayland = Boolean(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland');
    const kwinLog = process.env.KWIN_LOG_ENABLED === '1';
    let journalWarnings: KwinWarning[] = [];
    try {
      const text = await runCmd(
        'journalctl',
        ['--user', '-u', 'plasma-kwin_wayland', '--no-pager', '-n', '50', '--since', '1 hour ago'],
        15_000,
      ).catch(() => runCmd(
        'journalctl',
        ['-g', 'kwin|compositor|lagging behind', '--no-pager', '-n', '30', '--since', '1 hour ago'],
        15_000,
      ));
      const events = text.split('\n').filter(line => line.trim()).map(message => ({ message }));
      const health = analyzeCompositorHealth({ events, wayland });
      journalWarnings = health.recentWarnings;
    } catch {
      // journal unreadable
    }
    const lagCount = journalWarnings.filter(warning => warning.kind === 'lag').length;
    return {
      timestamp,
      wayland,
      kwinLogEnabled: kwinLog,
      lagCount,
      dropCount: journalWarnings.filter(warning => warning.kind === 'dropped').length,
      recentWarnings: journalWarnings,
      compositorHealth: lagCount === 0 ? 'good' : lagCount >= 3 ? 'degraded' : 'watch',
      compositorNote: wayland
        ? (lagCount > 0
          ? `KWin lag warnings detected (${lagCount}) — correlate with Timeline for I2C/GPU kernel events.`
          : 'No recent KWin lag warnings. Enable KWIN_LOG_ENABLED=1 for deeper frame timing.')
        : 'X11 session — compositor metrics require Wayland/KWin.',
      inputLatencyNote: 'Relative input latency needs libinput + KWin presentation timestamps — advisory metric only in this build.',
      dbusAvailable: await commandAvailable('dbus-send'),
    };
  }
  async getDesktopStabilitySnapshot(rawOptions: unknown = {}) {
    const options = normalizeOptions(rawOptions);
    const workload = options.workload ?? 'desktop';
    const rawServices: unknown = options.services ?? await monitor.getServices();
    const services = normalizeServices(rawServices);
    const [
      watchdog, panicKdump, oom, hung, scheduler, priorities, cstates, wakeups, power, compositor,
    ] = await Promise.all([
      this.getWatchdogPanel(workload),
      this.getPanicKdump(),
      this.getOomHistory(),
      this.getHungTasks(),
      this.getSchedulerDashboard(),
      this.getPriorityAudit(),
      this.getCstateAnalysis(),
      this.getWakeupSources(),
      this.getPowerConflictAudit(services),
      this.getCompositorInputHints(),
    ]);

    const alerts: string[] = [];
    for (const recommendation of watchdog.recommendations) {
      const current = watchdog.values.find(value => value.key === recommendation.key);
      if (current && current.current != null && recommendation.recommended != null
        && current.current !== recommendation.recommended) {
        alerts.push(`Watchdog ${recommendation.key}: ${current.current} → recommended ${recommendation.recommended}`);
      }
    }
    if (oom.events.length > 0) alerts.push(`${oom.events.length} OOM kills in last 30 days`);
    if (hung.tasks.length > 0) alerts.push(`${hung.tasks.length} hung task events in journal`);
    if (power.conflicts.length > 0) alerts.push('Conflicting power daemons active');
    const firstCstateIssue = cstates.analysis.issues[0];
    if (firstCstateIssue) alerts.push(firstCstateIssue);

    return {
      timestamp: Date.now(),
      workload,
      watchdog,
      panicKdump,
      oom,
      hung,
      scheduler,
      priorities,
      cstates,
      wakeups,
      power,
      compositor,
      alerts,
    };
  }
}
