// Resource-limit + FD history snapshot for Codex diagnostics.

import fs from 'fs/promises';
import {
  auditResourceLimits, buildFdRemediation, compareUnitDeclaredLimits, computeFdUsage, detectFdLeak,
  parseProcLimits, parseSystemdDeclaredLimits,
  type ResourceLimitRow,
} from './resource-limit-intelligence.js';
import { parsePsiPressure } from './network-diagnostics-intelligence.js';
import { readSys } from '../sys-read.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';

interface FdSample {
  readonly at?: number;
  readonly count?: number;
  readonly openFds?: number;
  readonly timestamp?: number;
}

type FdHistory = Record<string, FdSample[]>;

interface FdAlert {
  readonly pid: number;
  readonly comm: string;
  readonly ratio: number | null;
  readonly level: string;
  readonly remediation: { readonly hint: string };
}

interface FdLeakAlert {
  readonly pid: number;
  readonly comm: string;
  readonly leaking: boolean;
  readonly growth?: number;
  readonly remediation: { readonly hint: string };
}

interface CodexProcess {
  readonly pid: number;
  readonly name: string;
  readonly systemdUnit?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseFdSample(sample: unknown): FdSample[] {
  if (!isRecord(sample)) return [];
  const openFds = finiteNumber(sample.openFds);
  const timestamp = finiteNumber(sample.timestamp);
  if (openFds === null || timestamp === null) return [];
  return [{ openFds, timestamp }];
}

export async function loadFdHistory(fdHistoryFile: string): Promise<FdHistory> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(fdHistoryFile, 'utf8'));
    if (!isRecord(parsed)) return {};
    const history: FdHistory = {};
    for (const [pid, samples] of Object.entries(parsed)) {
      if (!/^\d+$/.test(pid) || !Array.isArray(samples)) continue;
      history[pid] = samples.flatMap(parseFdSample).slice(-8);
    }
    return history;
  } catch {
    return {};
  }
}

async function saveFdHistory(history: FdHistory, configDir: string, fdHistoryFile: string): Promise<void> {
  await fs.mkdir(configDir, { recursive: true });
  const trimmed: FdHistory = {};
  for (const [pid, samples] of Object.entries(history)) {
    trimmed[pid] = (samples ?? []).slice(-8);
  }
  await fs.writeFile(fdHistoryFile, JSON.stringify(trimmed));
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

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

async function processResourceRow(
  proc: CodexProcess,
  now: number,
  fdHistory: FdHistory,
  systemdLimitProps: string,
  cmd: (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>,
): Promise<{
  row: ResourceLimitRow | null;
  fdAlert: FdAlert | null;
  leak: FdLeakAlert | null;
  mismatch: {
    pid: number;
    comm: string;
    unit: string;
    mismatches: ReturnType<typeof compareUnitDeclaredLimits>;
  } | null;
}> {
  const pid = proc.pid;
  const limitsText = await readSys(`/proc/${pid}/limits`);
  if (!limitsText) return { row: null, fdAlert: null, leak: null, mismatch: null };

  const limits = parseProcLimits(limitsText);
  let openFds = 0;
  try {
    openFds = (await listDir(`/proc/${pid}/fd`)).length;
  } catch { /* process exited */ }

  const nofile = limits['Max open files'];
  const fdUsage = computeFdUsage({ openFds, softLimit: nofile?.soft });
  const remediation = buildFdRemediation({
    launchMethod: proc.systemdUnit ? 'systemd' : 'pam',
    pid,
    unitName: proc.systemdUnit,
  });

  const fdAlert: FdAlert | null = fdUsage.level !== 'ok' && fdUsage.level !== 'unknown'
    ? { pid, comm: proc.name, ...fdUsage, remediation }
    : null;

  const histKey = String(pid);
  const samples = [...(fdHistory[histKey] ?? []), { openFds, timestamp: now }].slice(-8);
  fdHistory[histKey] = samples;
  const leakResult = detectFdLeak(samples);
  const leak: FdLeakAlert | null = leakResult.leaking
    ? { pid, comm: proc.name, ...leakResult, remediation }
    : null;

  let mismatch: {
    pid: number;
    comm: string;
    unit: string;
    mismatches: ReturnType<typeof compareUnitDeclaredLimits>;
  } | null = null;
  if (proc.systemdUnit) {
    const show = await cmd('systemctl', ['show', proc.systemdUnit, `--property=${systemdLimitProps}`]);
    const declared = parseSystemdDeclaredLimits(show ?? '');
    const mismatches = compareUnitDeclaredLimits(declared, limits);
    if (mismatches.length) {
      mismatch = { pid, comm: proc.name, unit: proc.systemdUnit, mismatches };
    }
  }

  const nonDefault = Object.entries(limits).filter(([, value]) =>
    value.soft !== Infinity && value.soft !== 1024);
  return {
    row: { pid, comm: proc.name, limits, openFds, fdUsage, nonDefault: nonDefault.map(([k]) => k) },
    fdAlert,
    leak,
    mismatch,
  };
}

export async function collectResourceLimitSnapshot(opts: {
  readonly processes: readonly CodexProcess[];
  readonly configDir: string;
  readonly fdHistoryFile: string;
  readonly systemdLimitProps: string;
  readonly cmd: (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;
}) {
  const rows: ResourceLimitRow[] = [];
  const fdAlerts: FdAlert[] = [];
  const leakCandidates: FdLeakAlert[] = [];
  const limitMismatches: Array<{
    pid: number;
    comm: string;
    unit: string;
    mismatches: ReturnType<typeof compareUnitDeclaredLimits>;
  }> = [];
  const fdHistory = await loadFdHistory(opts.fdHistoryFile);
  const now = Date.now();

  for (const proc of opts.processes.slice(0, 80)) {
    const result = await processResourceRow(proc, now, fdHistory, opts.systemdLimitProps, opts.cmd);
    if (result.row) rows.push(result.row);
    if (result.fdAlert) fdAlerts.push(result.fdAlert);
    if (result.leak) leakCandidates.push(result.leak);
    if (result.mismatch) limitMismatches.push(result.mismatch);
  }

  try {
    await saveFdHistory(fdHistory, opts.configDir, opts.fdHistoryFile);
  } catch (error: unknown) {
    logWarn('FD history persistence failed:', sanitizeErrorMessage(error));
  }
  const psi = await readPsiSnapshot();

  return {
    audit: auditResourceLimits(rows),
    fdAlerts: fdAlerts.sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0)).slice(0, 20),
    leakCandidates: leakCandidates.sort((a, b) => (b.growth ?? 0) - (a.growth ?? 0)).slice(0, 15),
    limitMismatches: limitMismatches.slice(0, 15),
    psi,
  };
}
