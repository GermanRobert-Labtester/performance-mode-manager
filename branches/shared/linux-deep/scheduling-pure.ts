// Scheduling subsystem intelligence — features 1–10.
// Pure + shared decls (async collectors live in scheduling-intelligence.ts).

import {
  cmd, readSys, readProcPid, listProcPids, parseKeyValueColon,
  makeFeature, samplePids, readKernelConfig, type FeatureMap,
} from './helpers.js';
import { parseKernelConfigText, detectPreemptionModel } from '../monitoring/kernel-tuning-intelligence.js';

export const SCHED_POLICY: Readonly<Record<number, string>> = Object.freeze({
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

export function parseProcStatLine(text: unknown) {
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

export function parseProcSched(text: unknown) {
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

export function parseSchedstat(text: unknown) {
  const lines = String(text ?? '').split('\n').filter(Boolean);
  const cpus: Array<{ readonly cpu: number; readonly time: number; readonly runqueue: number; readonly runqueueSlices: number }> = [];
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

export function parseIsolcpus(cmdline: unknown = '') {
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

export function parseCpuAffinity(mask: unknown = '') {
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

export function simulateNiceWeight(nice: unknown) {
  const n = Number.parseInt(String(nice ?? ''), 10);
  if (!Number.isFinite(n) || n < -20 || n > 19) return null;
  const idx = n + 20;
  return CFS_WEIGHT_TABLE[idx] ?? null;
}

export type SchedulingRow = NonNullable<ReturnType<typeof parseProcStatLine>>;
export type DeadlineTask = { readonly pid: number; readonly comm: string; readonly dl?: { readonly runtime?: string | null; readonly deadline?: string | null } };

export function classifySchedulingMix(rows: readonly SchedulingRow[] = []) {
  const byPolicy: Record<string, number> = {};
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

export function parseRtThrottleLines(text: unknown) {
  const hits: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/sched: RT throttling activated|RT throttling/i.test(line)) {
      hits.push(line.trim());
    }
  }
  return hits;
}

export function adviseDeadlineTasks(tasks: readonly DeadlineTask[] = []) {
  const risks: Array<{ readonly pid: number; readonly comm: string; readonly issue: string; readonly runtime: number; readonly deadline: number }> = [];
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

