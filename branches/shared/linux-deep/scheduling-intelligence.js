// Scheduling subsystem intelligence — features 1–10.

import {
  cmd, readSys, readProcPid, listProcPids, parseKeyValueColon,
  makeFeature, samplePids, readKernelConfig,
} from './helpers.js';
import { parseKernelConfigText, detectPreemptionModel } from '../monitoring/kernel-tuning-intelligence.js';

export const SCHED_POLICY = Object.freeze({
  0: 'SCHED_NORMAL',
  1: 'SCHED_FIFO',
  2: 'SCHED_RR',
  3: 'SCHED_BATCH',
  5: 'SCHED_IDLE',
  6: 'SCHED_DEADLINE',
});

export const CFS_WEIGHT_TABLE = Object.freeze(
  Array.from({ length: 40 }, (_, nice) => {
    const weight = Math.round(1024 / Math.pow(1.25, nice));
    return { nice, weight, relativePct: Math.round((weight / 1024) * 100) };
  }),
);

export function parseProcStatLine(text) {
  const raw = String(text ?? '').trim();
  const close = raw.lastIndexOf(')');
  if (close < 0) return null;
  const head = raw.slice(0, close + 1);
  const tail = raw.slice(close + 2).trim().split(/\s+/);
  const open = head.indexOf('(');
  const comm = head.slice(open + 1, close);
  const pid = Number.parseInt(head.slice(0, open).trim(), 10);
  if (!Number.isFinite(pid)) return null;
  const priority = Number.parseInt(tail[15] ?? '', 10);
  const nice = Number.parseInt(tail[16] ?? '', 10);
  const policy = Number.parseInt(tail[38] ?? '', 10);
  const utime = Number.parseInt(tail[11] ?? '', 10);
  const stime = Number.parseInt(tail[12] ?? '', 10);
  const cswch = Number.parseInt(tail[19] ?? '', 10);
  return {
    pid, comm, priority, policy, policyName: SCHED_POLICY[policy] ?? `policy-${policy}`,
    nice, utime, stime, cswch,
  };
}

export function parseProcSched(text) {
  const kv = parseKeyValueColon(text);
  return {
    policy: kv['policy'] ?? null,
    prio: Number.parseInt(kv['prio'] ?? '', 10),
    nrVoluntarySwitches: Number.parseInt(kv['nr_voluntary_switches'] ?? '', 10),
    nrInvoluntarySwitches: Number.parseInt(kv['nr_involuntary_switches'] ?? '', 10),
    se: {
      sumExecRuntime: kv['se.sum_exec_runtime'] ?? null,
      avgLoad: kv['se.avg_load_sum'] ?? null,
    },
    dl: {
      runtime: kv['dl.runtime'] ?? null,
      deadline: kv['dl.deadline'] ?? null,
      flags: kv['dl.flags'] ?? null,
    },
  };
}

export function parseSchedstat(text) {
  const lines = String(text ?? '').split('\n').filter(Boolean);
  const cpus = [];
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3) continue;
    cpus.push({
      cpu: cpus.length,
      time: Number.parseInt(cols[0], 10),
      runqueue: Number.parseInt(cols[1], 10),
      runqueueSlices: Number.parseInt(cols[2], 10),
    });
  }
  return { cpus, lineCount: lines.length };
}

export function parseIsolcpus(cmdline = '') {
  const m = /\bisolcpus=([^\s]+)/.exec(String(cmdline ?? ''));
  if (!m) return [];
  return m[1].split(',').flatMap(part => {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(n => Number.parseInt(n, 10));
      if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
      const out = [];
      for (let i = a; i <= b; i += 1) out.push(i);
      return out;
    }
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) ? [n] : [];
  });
}

export function parseCpuAffinity(mask = '') {
  const text = String(mask ?? '').trim();
  if (!text) return [];
  if (/^[\da-f]+$/i.test(text) && text.length > 2) {
    const bits = [];
    const hex = text.replace(/^0x/i, '');
    for (let i = 0; i < hex.length * 4; i += 1) {
      const nibble = hex[hex.length - 1 - Math.floor(i / 4)];
      if ((Number.parseInt(nibble, 16) >> (i % 4)) & 1) bits.push(i);
    }
    return bits;
  }
  return text.split(',').map(n => Number.parseInt(n.trim(), 10)).filter(Number.isFinite);
}

export function simulateNiceWeight(nice) {
  const n = Number.parseInt(nice, 10);
  if (!Number.isFinite(n) || n < -20 || n > 19) return null;
  const idx = n + 20;
  return CFS_WEIGHT_TABLE[idx] ?? null;
}

export function classifySchedulingMix(rows = []) {
  const byPolicy = {};
  let rtCount = 0;
  let dlCount = 0;
  let highCswch = 0;
  for (const row of rows) {
    byPolicy[row.policyName] = (byPolicy[row.policyName] ?? 0) + 1;
    if (row.policy === 1 || row.policy === 2) rtCount += 1;
    if (row.policy === 6) dlCount += 1;
    if (row.cswch > 50_000) highCswch += 1;
  }
  const level = rtCount > 8 || dlCount > 4 ? 'warning' : 'ok';
  return { byPolicy, rtCount, dlCount, highCswch, level };
}

export function parseRtThrottleLines(text) {
  const hits = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/sched: RT throttling activated|RT throttling/i.test(line)) {
      hits.push(line.trim());
    }
  }
  return hits;
}

export function adviseDeadlineTasks(tasks = []) {
  const risks = [];
  for (const t of tasks) {
    const runtime = Number.parseInt(t.dl?.runtime ?? '', 10);
    const deadline = Number.parseInt(t.dl?.deadline ?? '', 10);
    if (runtime > 0 && deadline > 0 && runtime >= deadline) {
      risks.push({ pid: t.pid, comm: t.comm, issue: 'runtime >= deadline', runtime, deadline });
    }
  }
  return {
    taskCount: tasks.length,
    risks,
    admission: risks.length ? 'reject_or_repair' : 'ok',
  };
}

export async function inspectSchedulingPolicies() {
  const features = {};
  const pids = await listProcPids({ max: 2048 });
  const sampled = samplePids(pids, 0.04, 12, 48);
  const rows = [];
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

export async function collectSchedulingIntelligence() {
  const parts = await Promise.all([
    inspectSchedulingPolicies(),
    monitorRtThrottle(),
    adviseDeadlineAdmission(),
    checkPreemptRt(),
    validateCpuIsolation(),
    simulateNiceImpact(),
    buildSchedulerSnapshot(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}