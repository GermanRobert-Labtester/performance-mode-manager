// Pure process-line parsing helpers for MonitorService.

import { isKillableProcessName } from '../tuning/process-policy.js';
import { sanitizeProcessCommand } from '../safe-path.js';
import { internString } from '../perf/index.js';
import { REALTIME_NICE } from './monitor-service-types.js';

export interface ParsedProcessFields {
  pid: number;
  user: string;
  priority: number;
  nice: number;
  realtime: boolean;
  cpu: number;
  mem: number;
  rss: number;
  state: string;
  name: string;
  killable: boolean;
}

function parseCoreFields(parts: string[]): {
  pid: number;
  niceRaw: number;
  realtime: boolean;
  cpu: number;
  mem: number;
  rss: number;
  priority: number;
} | null {
  if (parts.length < 8) return null;
  const pid = parseInt(parts[0], 10);
  if (!Number.isFinite(pid) || pid <= 0) return null;
  const niceRaw = parseInt(parts[3], 10);
  const realtime = !Number.isFinite(niceRaw);
  const cpu = parseFloat(parts[4]);
  const mem = parseFloat(parts[5]);
  const rssKb = parseInt(parts[6], 10);
  if (!Number.isFinite(cpu) || !Number.isFinite(mem)) return null;
  const rss = Number.isFinite(rssKb) ? rssKb * 1024 : 0;
  if (rss <= 0) return null;
  return {
    pid,
    niceRaw,
    realtime,
    cpu,
    mem,
    rss,
    priority: parseInt(parts[2], 10),
  };
}

export function parsePsProcessLine(
  line: string,
  selfPid: number = process.pid,
): ParsedProcessFields | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/);
  const core = parseCoreFields(parts);
  if (!core) return null;
  const nice = core.realtime ? REALTIME_NICE : core.niceRaw;
  if (!Number.isFinite(nice)) return null;

  const command = internString(sanitizeProcessCommand(parts.slice(8).join(' ') || '?'));
  const user = internString(sanitizeProcessCommand(parts[1] || '?', 64));
  const state = internString(sanitizeProcessCommand(parts[7] || '?', 16));
  return {
    pid: core.pid,
    user,
    priority: Number.isFinite(core.priority) ? core.priority : 0,
    nice,
    realtime: core.realtime,
    cpu: core.cpu,
    mem: core.mem,
    rss: core.rss,
    state,
    name: command,
    killable: core.pid > 1 && core.pid !== selfPid && isKillableProcessName(command),
  };
}
