// Process /proc scanning helpers for app optimization.

import fs from 'fs/promises';
import type { AppOptimizationProcessRow, ProcessInfo } from './app-optimization-types.js';

export async function processInfo(pid: string | number): Promise<ProcessInfo | null> {
  try {
    const [comm, status, maps] = await Promise.all([
      fs.readFile(`/proc/${pid}/comm`, 'utf8'),
      fs.readFile(`/proc/${pid}/status`, 'utf8'),
      fs.readFile(`/proc/${pid}/maps`, 'utf8').catch(() => ''),
    ]);
    const allowed = /^Cpus_allowed_list:\s*(.+)$/m.exec(status)?.[1]?.trim() ?? null;
    const oomScore = /^oom_score_adj:\s*(-?\d+)$/m.exec(
      await fs.readFile(`/proc/${pid}/oom_score_adj`, 'utf8')
        .then(v => `oom_score_adj:${v.trim()}`)
        .catch(() => ''),
    )?.[1] ?? null;
    return {
      pid: Number(pid),
      executable: comm.trim(),
      affinity: allowed,
      oomScoreAdj: oomScore == null ? null : Number(oomScore),
      maps,
    };
  } catch {
    return null;
  }
}

async function oomRowForInfo(
  pid: string,
  info: ProcessInfo,
): Promise<AppOptimizationProcessRow | null> {
  const [score, status] = await Promise.all([
    fs.readFile(`/proc/${pid}/oom_score`, 'utf8').catch(() => ''),
    fs.readFile(`/proc/${pid}/status`, 'utf8').catch(() => ''),
  ]);
  const rssKb = Number.parseInt(/^VmRSS:\s*(\d+)/m.exec(status)?.[1] ?? '', 10);
  const oomScore = Number.parseInt(score, 10);
  if (!Number.isFinite(oomScore)) return null;
  return {
    pid: info.pid,
    executable: info.executable,
    oomScore,
    oomScoreAdj: info.oomScoreAdj,
    rssKb: Number.isFinite(rssKb) ? rssKb : null,
  };
}

export async function collectProcessSnapshot(pids: readonly string[]): Promise<{
  names: Set<string>;
  oomProcesses: AppOptimizationProcessRow[];
}> {
  const names = new Set<string>();
  const oomProcesses: AppOptimizationProcessRow[] = [];
  for (const pid of pids.filter(p => /^\d+$/.test(p)).slice(0, 4096)) {
    const info = await processInfo(pid);
    if (!info) continue;
    names.add(info.executable);
    const row = await oomRowForInfo(pid, info);
    if (row) oomProcesses.push(row);
  }
  return { names, oomProcesses };
}
