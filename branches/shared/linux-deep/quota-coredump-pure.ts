// Quota / coredump intelligence — features 37–51.
// Pure + shared decls (async collectors live in quota-coredump-intelligence.ts).

import {
  cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap,
} from './helpers.js';
import {
  parseCoredumpctlList, parseCrashJournal, unifyCrashTimeline,
} from '../codex/crash-intelligence.js';
import { matchKernelOops, hashOopsSignature } from '../codex/oops-pattern-database.js';

export function parseDfInodeUsage(text: unknown) {
  const rows: Array<{
    readonly filesystem: string;
    readonly mount: string;
    readonly iusePct: number | null;
    readonly inodesTotal: string | null;
    readonly inodesUsed: string | null;
  }> = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 6) continue;
    const iuse = Number.parseInt((cols[4] ?? '').replace('%', ''), 10);
    rows.push({
      filesystem: cols[0],
      mount: cols[cols.length - 1],
      iusePct: Number.isFinite(iuse) ? iuse : null,
      inodesTotal: cols[1] ?? null,
      inodesUsed: cols[2] ?? null,
    });
  }
  return rows;
}

export function parseRepquotaSummary(text: unknown) {
  const users: Array<{ readonly id: string; readonly used: string; readonly soft: string; readonly hard: string; readonly grace: string | null }> = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/^#\d+/.test(line.trim())) continue;
    const cols = line.trim().split(/\s+/);
    users.push({ id: cols[0], used: cols[2], soft: cols[3], hard: cols[4], grace: cols[5] ?? null });
  }
  return users;
}

export function parseCoredumpConf(text: unknown) {
  const kv = parseKeyValueFile(text, { sep: '=' });
  return {
    storage: kv.Storage ?? kv.storage ?? 'external',
    maxUse: kv.MaxUse ?? kv.maxuse ?? null,
    processSizeMax: kv.ProcessSizeMax ?? null,
    externalSizeMax: kv.ExternalSizeMax ?? null,
  };
}

export function rankCrashFrequency(
  rows: ReadonlyArray<{ readonly comm?: string | null; readonly signal?: string | null }> = [],
  windowHours = 168,
) {
  const byComm = new Map<string, number>();
  for (const row of rows) {
    const key = row.comm ?? row.signal ?? 'unknown';
    byComm.set(key, (byComm.get(key) ?? 0) + 1);
  }
  const ranking = [...byComm.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([comm, count]) => ({ comm, count }));
  const total = rows.length;
  const ratePerDay = windowHours > 0 ? (total / windowHours) * 24 : total;
  return { total, ratePerDay, ranking, level: ratePerDay > 3 ? 'warning' : 'ok' };
}

export function assessCoredumpBudget(
  conf: { readonly maxUse?: string | null },
  listRows: ReadonlyArray<{ readonly hasCoredump?: boolean }> = [],
) {
  const withDump = listRows.filter(r => r.hasCoredump).length;
  const hints: string[] = [];
  if (conf.maxUse && /[^0-9]/.test(conf.maxUse)) hints.push(`MaxUse=${conf.maxUse}`);
  if (withDump > 20) hints.push(`${withDump} stored coredumps — vacuum old entries`);
  return { withDump, conf, hints };
}

export function extractOopsFrames(text: unknown) {
  const frames: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const sym = /\b([a-zA-Z0-9_.]+)\+0x[0-9a-f]+\b/.exec(line);
    if (sym) frames.push(sym[1]);
    const bracket = /\[([a-zA-Z0-9_.]+)\]/.exec(line);
    if (bracket && /[a-z_]/.test(bracket[1])) frames.push(bracket[1]);
  }
  return [...new Set(frames)].slice(0, 20);
}

