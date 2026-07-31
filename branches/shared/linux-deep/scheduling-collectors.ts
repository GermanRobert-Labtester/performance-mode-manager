// Scheduling subsystem intelligence — features 1–10.
// Async collectors extracted from scheduling-intelligence.ts.
import {
  cmd, readSys, readProcPid, listProcPids, parseKeyValueColon,
  makeFeature, samplePids, readKernelConfig, type FeatureMap,
} from './helpers.js';
import { parseKernelConfigText, detectPreemptionModel } from '../monitoring/kernel-tuning-intelligence.js';
import {
  parseProcStatLine,
  parseProcSched,
  parseSchedstat,
  parseIsolcpus,
  parseCpuAffinity,
  simulateNiceWeight,
  classifySchedulingMix,
  parseRtThrottleLines,
  adviseDeadlineTasks,
  CFS_WEIGHT_TABLE,
} from './scheduling-pure.js';
import type { SchedulingRow } from './scheduling-pure.js';

export async function inspectSchedulingPolicies() {
  const features: FeatureMap = {};
  const pids = await listProcPids({ max: 2048 });
  const sampled = samplePids(pids, 0.04, 12, 48);
  const rows: SchedulingRow[] = [];
  for (const pid of sampled) {
    const stat = await readProcPid(pid, 'stat');
    const parsed = parseProcStatLine(stat);
    if (parsed) rows.push(parsed);
  }
  const mix = classifySchedulingMix(rows);
  const available = rows.length > 0;
  features[1] = makeFeature(
    available ? (mix.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
    { sampled: rows.length, mix, topCswch: [...rows].sort((a, b) => b.cswch - a.cswch).slice(0, 8) },
    available
      ? `Sampled ${rows.length} processes: ${Object.entries(mix.byPolicy).map(([k, v]) => `${k}=${v}`).join(', ')}`
      : 'Could not read /proc/*/stat',
    mix.rtCount > 8 ? ['High RT task count — verify RT budget and priority inheritance'] : [],
  );
  features[8] = makeFeature(
    available ? 'info' : 'unavailable',
    { rtTasks: mix.rtCount, dlTasks: mix.dlCount },
    'CFS bandwidth pressure inferred from RT/DL task prevalence in sample',
    mix.rtCount > 4 ? ['Review cgroup cpu.max and RT runtime sysctls'] : [],
  );
  features[9] = makeFeature(
    available ? (mix.highCswch > 3 ? 'warning' : 'ok') : 'unavailable',
    { highCswch: mix.highCswch },
    `${mix.highCswch} sampled tasks show elevated context switch counts`,
    mix.highCswch > 3 ? ['Inspect top cswch PIDs for busy-poll or lock contention'] : [],
  );
  return { available, features };
}
export async function monitorRtThrottle() {
  const rtPeriod = await readSys('/proc/sys/kernel/sched_rt_period_us');
  const rtRuntime = await readSys('/proc/sys/kernel/sched_rt_runtime_us');
  const journal = await cmd('journalctl', ['-k', '--no-pager', '-n', '200', '--output=cat', '-g', 'RT throttl'], 10_000);
  const dmesg = journal ? null : await cmd('dmesg', ['-T'], 8000);
  const hits = parseRtThrottleLines(journal ?? dmesg ?? '');
  const available = rtPeriod != null || hits.length > 0;
  const throttled = hits.length > 0;
  return {
    available,
    features: {
      2: makeFeature(
        available ? (throttled ? 'warning' : 'ok') : 'unavailable',
        { sched_rt_period_us: rtPeriod, sched_rt_runtime_us: rtRuntime, throttleEvents: hits.length, recent: hits.slice(-5) },
        throttled
          ? `RT throttling observed (${hits.length} kernel messages)`
          : 'No recent RT throttle events in kernel log sample',
        throttled
          ? ['Reduce RT priority usage or raise sched_rt_runtime_us carefully', 'Check SCHED_FIFO tasks for tight loops']
          : [],
      ),
    },
  };
}
export async function adviseDeadlineAdmission() {
  const pids = await listProcPids({ max: 1024 });
  const dlTasks = [];
  for (const pid of pids.slice(0, 120)) {
    const stat = await readProcPid(pid, 'stat');
    const parsed = parseProcStatLine(stat);
    if (!parsed || parsed.policy !== 6) continue;
    const sched = parseProcSched(await readProcPid(pid, 'sched'));
    dlTasks.push({ pid, comm: parsed.comm, dl: sched.dl });
  }
  const advice = adviseDeadlineTasks(dlTasks);
  const available = true;
  return {
    available,
    features: {
      3: makeFeature(
        advice.risks.length ? 'warning' : 'ok',
        advice,
        advice.taskCount
          ? `${advice.taskCount} SCHED_DEADLINE tasks; ${advice.risks.length} admission risks`
          : 'No SCHED_DEADLINE tasks detected in scan window',
        advice.risks.length
          ? ['Repair DL runtime/deadline pairs before admitting new DL tasks']
          : [],
      ),
    },
  };
}
export async function checkPreemptRt() {
  const version = await cmd('uname', ['-v']);
  const configText = await readKernelConfig();
  const config = configText ? parseKernelConfigText(configText) : {};
  const model = detectPreemptionModel(config);
  const isRt = model?.id === 'rt' || /PREEMPT_RT|preempt_rt/i.test(version ?? '');
  const available = Boolean(version || configText);
  return {
    available,
    features: {
      4: makeFeature(
        available ? 'ok' : 'unavailable',
        { version: version?.trim() ?? null, preemption: model, configRt: config.CONFIG_PREEMPT_RT ?? null },
        isRt ? 'PREEMPT_RT kernel detected' : `Kernel preemption model: ${model?.label ?? 'unknown'}`,
        !isRt ? ['For pro-audio/low-latency, consider a PREEMPT_RT kernel build'] : [],
      ),
    },
  };
}
export async function validateCpuIsolation() {
  const cmdline = await readSys('/etc/kernel/cmdline') ?? await readSys('/proc/cmdline');
  const isolated = parseIsolcpus(cmdline);
  const violations = [];
  const pids = await listProcPids({ max: 256 });
  for (const pid of samplePids(pids, 0.08, 6, 24)) {
    const status = await readProcPid(pid, 'status');
    const mask = /Cpus_allowed_list:\s*(\S+)/.exec(status ?? '')?.[1];
    const affinity = parseCpuAffinity(mask);
    if (!isolated.length || !affinity.length) continue;
    const onIso = affinity.some(c => isolated.includes(c));
    if (onIso) {
      const comm = /Name:\s*(\S+)/.exec(status ?? '')?.[1] ?? String(pid);
      violations.push({ pid, comm, affinity, isolated });
    }
  }
  const available = cmdline != null;
  return {
    available,
    features: {
      5: makeFeature(
        available ? (violations.length ? 'warning' : 'ok') : 'unavailable',
        { isolcpus: isolated, violations: violations.slice(0, 10) },
        isolated.length
          ? `isolcpus=${isolated.join(',')}; ${violations.length} sampled tasks on isolated CPUs`
          : 'No isolcpus= in kernel cmdline',
        violations.length
          ? ['Move IRQs and housekeeping off isolated CPUs', 'Use cgroup/cpuset for workload pinning']
          : isolated.length ? [] : ['Set isolcpus= for latency-sensitive workloads if needed'],
      ),
    },
  };
}
export async function simulateNiceImpact() {
  const examples = [-5, 0, 5, 10, 15].map(simulateNiceWeight).filter(Boolean);
  return {
    available: true,
    features: {
      6: makeFeature(
        'ok',
        { table: CFS_WEIGHT_TABLE, examples },
        'CFS weight table for nice -20..19 (relative to nice 0)',
        ['Use sparingly — nice changes affect whole process groups via autogroup'],
      ),
    },
  };
}
export async function buildSchedulerSnapshot() {
  const schedstat = parseSchedstat(await readSys('/proc/schedstat'));
  const latency = await readSys('/proc/sys/kernel/sched_latency_ns');
  const autogroup = await readSys('/proc/sys/kernel/sched_autogroup_enabled');
  const available = schedstat.lineCount > 0 || latency != null;
  return {
    available,
    features: {
      7: makeFeature(
        available ? 'ok' : 'unavailable',
        { schedstat, sched_latency_ns: latency, autogroup_enabled: autogroup },
        `schedstat CPUs: ${schedstat.cpus.length}; sched_latency_ns=${latency ?? 'n/a'}`,
        [],
      ),
      10: makeFeature(
        autogroup != null ? 'ok' : 'unavailable',
        { sched_autogroup_enabled: autogroup },
        autogroup === '0'
          ? 'Autogroup disabled — desktop session fairness may suffer'
          : 'Autogroup enabled (default desktop behaviour)',
        autogroup === '0' ? ['Enable sched_autogroup_enabled for interactive desktop fairness'] : [],
      ),
    },
  };
}

