// Desktop stability, responsiveness, and deep power orchestration.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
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
  analyzeProcessPriorities,
  parseCpuidleStates,
  analyzeCstateGap,
  rankWakeupSources,
  detectPowerDaemonConflicts,
  parseSystemConfWatchdog,
  recommendSystemdWatchdog,
} from './desktop-stability-intelligence.js';
import { analyzeCompositorHealth } from './kwin-compositor-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { parseMemoryPsi, classifyMemoryPressure } from './memory-intelligence.js';


async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function runCmd(binary, args, timeout = 15_000) {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8',
  });
  return `${stdout}\n${stderr}`;
}

async function readSysctl(path) {
  try {
    const safe = assertSafeSystemPath(path, { forWrite: false });
    return parseSysctlValue(await fs.readFile(safe, 'utf8'));
  } catch {
    return null;
  }
}

export class DesktopStabilityService {
  async getWatchdogPanel(workload = 'desktop') {
    const timestamp = Date.now();
    const values = [];
    for (const row of WATCHDOG_SYSCTLS) {
      values.push({ ...row, current: await readSysctl(row.path) });
    }
    const hw = {
      devWatchdog: await fs.access('/dev/watchdog').then(() => true).catch(() => false),
      sp5100Loaded: (await runCmd('lsmod', [], 5000).catch(() => '')).includes('sp5100_tco'),
    };
    const systemConf = parseSystemConfWatchdog(
      await fs.readFile('/etc/systemd/system.conf', 'utf8').catch(() => '')
    );
    return {
      timestamp,
      values,
      recommendations: recommendWatchdogProfile(workload),
      hardware: hw,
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
        kdump = { operational: false, raw: error?.message || String(error) };
      }
    }
    return { timestamp, panic, kdump };
  }

  async getOomHistory() {
    const timestamp = Date.now();
    const events = [];
    let psi = null;
    try {
      const psiText = await fs.readFile('/proc/pressure/memory', 'utf8');
      psi = classifyMemoryPressure(parseMemoryPsi(psiText));
    } catch {
      psi = null;
    }
    try {
      const text = await runCmd('journalctl', ['-k', '--no-pager', '-g', 'Killed process', '-n', '30', '--since', '30 days ago'], 20_000);
      for (const line of text.split('\n')) {
        const ev = parseOomJournalLine(line);
        if (ev) events.push(ev);
      }
    } catch {
      // journal unreadable
    }
    return { timestamp, events, psi, suggestion: events.length
      ? 'Correlate OOM with PSI — gradual pressure suggests zram/swap tuning; spikes suggest a leak.'
      : null };
  }

  async getHungTasks() {
    const timestamp = Date.now();
    const tasks = [];
    try {
      const text = await runCmd('journalctl', ['-k', '--no-pager', '-g', 'blocked for more than', '-n', '20'], 15_000);
      for (const line of text.split('\n')) {
        const t = parseHungTaskLine(line);
        if (t) tasks.push(t);
      }
    } catch {
      // no journal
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
    const tunables = await kernelTuning.readSchedulerTunables();
    const kernel = await kernelTuning.readKernelConfig();
    const eevdf = kernel.options?.CONFIG_SCHED_CORE === 'y' || Number(kernel.options?.CONFIG_HZ) >= 250;
    return {
      timestamp,
      tunables,
      presets: SCHEDULER_PRESETS,
      scheduler: eevdf ? 'EEVDF (6.6+)' : 'CFS',
    };
  }

  async getPriorityAudit() {
    const timestamp = Date.now();
    const processes = await monitor.getProcesses();
    const enriched = [];
    for (const proc of (processes ?? []).slice(0, 40)) {
      let ioPriority = null;
      try {
        ioPriority = (await fs.readFile(`/proc/${proc.pid}/io`, 'utf8').catch(() => ''))
          .split('\n').find(l => l.startsWith('io_priority:'));
        ioPriority = ioPriority?.split(':')[1]?.trim() ?? null;
      } catch {
        ioPriority = null;
      }
      enriched.push({
        pid: proc.pid,
        name: proc.name,
        nice: proc.nice,
        cpu: proc.cpu,
        ioPriority,
        ionice: parseProcIonice(proc.pid, ioPriority),
      });
    }
    const audited = analyzeProcessPriorities(enriched);
    const highCpu = enriched.filter(p => p.cpu >= 40).slice(0, 8);
    return { timestamp, rules: PRIORITY_RULES, audited, highCpu, cpulimitAvailable: await commandAvailable('cpulimit') };
  }

  async getCstateAnalysis() {
    const timestamp = Date.now();
    const states = [];
    try {
      const cpu0 = '/sys/devices/system/cpu/cpu0/cpuidle';
      const stateDirs = await fs.readdir(cpu0).catch(() => []);
      for (const dir of stateDirs.filter(d => d.startsWith('state'))) {
        const base = `${cpu0}/${dir}`;
        const [name, time] = await Promise.all([
          fs.readFile(`${base}/name`, 'utf8').catch(() => dir),
          fs.readFile(`${base}/time`, 'utf8').catch(() => '0'),
        ]);
        states.push({
          name: name.trim(),
          timeUs: Number.parseInt(time.trim(), 10) || 0,
        });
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
    let interrupts = [];
    try {
      const text = await fs.readFile('/proc/interrupts', 'utf8');
      const lines = text.trim().split('\n').slice(1);
      for (const line of lines.slice(0, 40)) {
        const cols = line.trim().split(/\s+/);
        const irq = cols[0]?.replace(':', '');
        const count = Number.parseInt(cols[cols.length - 1], 10);
        if (!Number.isFinite(count)) continue;
        interrupts.push({ irq, label: cols.slice(1, -1).join(' '), delta: count });
      }
    } catch {
      interrupts = [];
    }
    const i2cNoise = interrupts.filter(r => /i2c|amd| xhci|xhci/i.test(r.label)).slice(0, 5);
    return { timestamp, top: rankWakeupSources(interrupts), i2cNoise };
  }

  async getPowerConflictAudit(services = null) {
    const timestamp = Date.now();
    const svc = services ?? await monitor.getServices();
    const audit = detectPowerDaemonConflicts(svc ?? []);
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
    let journalWarnings = [];
    try {
      const text = await runCmd('journalctl', ['--user', '-u', 'plasma-kwin_wayland', '--no-pager', '-n', '50', '--since', '1 hour ago'], 15_000)
        .catch(() => runCmd('journalctl', ['-g', 'kwin|compositor|lagging behind', '--no-pager', '-n', '30', '--since', '1 hour ago'], 15_000));
      const events = text.split('\n').filter(l => l.trim()).map(message => ({ message }));
      const health = analyzeCompositorHealth({ events, wayland });
      journalWarnings = health.recentWarnings ?? [];
    } catch {
      // journal unreadable
    }
    const lagCount = journalWarnings.filter(w => w.kind === 'lag').length;
    return {
      timestamp,
      wayland,
      kwinLogEnabled: kwinLog,
      lagCount,
      dropCount: journalWarnings.filter(w => w.kind === 'dropped').length,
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

  async getDesktopStabilitySnapshot(options = {}) {
    const workload = options.workload ?? 'desktop';
    const services = options.services ?? await monitor.getServices();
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

    const alerts = [];
    for (const rec of watchdog.recommendations ?? []) {
      const cur = watchdog.values.find(v => v.key === rec.key);
      if (cur && cur.current != null && rec.recommended != null && cur.current !== rec.recommended) {
        alerts.push(`Watchdog ${rec.key}: ${cur.current} → recommended ${rec.recommended}`);
      }
    }
    if ((oom.events ?? []).length) alerts.push(`${oom.events.length} OOM kills in last 30 days`);
    if ((hung.tasks ?? []).length) alerts.push(`${hung.tasks.length} hung task events in journal`);
    if ((power.conflicts ?? []).length) alerts.push('Conflicting power daemons active');
    if ((cstates.analysis?.issues ?? []).length) alerts.push(cstates.analysis.issues[0]);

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

export default new DesktopStabilityService();