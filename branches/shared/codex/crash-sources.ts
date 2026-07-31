// Crash source collectors extracted from crash-intelligence.

import fs from 'fs';
import path from 'path';
import os from 'os';

import {
  matchKernelOops,
  hashOopsSignature,
} from './oops-pattern-database.js';
import {
  extractOopsFrames,
  unifyCrashTimeline,
  buildCrashActions,
  type CrashEntry,
  type CrashAction,
} from './crash-intelligence.js';
import {
  collectFromCommands,
  type CrashSourcesBucket,
} from './crash-collect-commands.js';

type CommandRunner = (binary: string, args: readonly string[]) => Promise<string | null>;

function readBounded(filePath: string, maxBytes: number): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8').slice(0, maxBytes);
  } catch {
    return null;
  }
}

function readCrashSpoolFile(fullPath: string, maxBytes: number): string | null {
  const resolved = path.resolve(fullPath);
  if (!resolved.startsWith('/var/spool/abrt/') && !resolved.startsWith('/var/crash/')) return null;
  return readBounded(resolved, maxBytes);
}

function parseAbrtDir(dir: string): CrashEntry[] {
  const entries: CrashEntry[] = [];
  if (!fs.existsSync(dir)) return entries;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return entries;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (!fs.statSync(full).isDirectory()) continue;
    const report = readCrashSpoolFile(path.join(full, 'report.txt'), 65536);
    const reason = readCrashSpoolFile(path.join(full, 'reason'), 256)?.trim();
    const time = readCrashSpoolFile(path.join(full, 'time'), 64)?.trim();
    const frames = report ? extractOopsFrames(report) : [];
    entries.push({
      source: 'abrt',
      id: name,
      timestamp: time || null,
      summary: reason || name,
      match: frames.length ? matchKernelOops(frames, os.release()) : null,
      signature: frames.length ? hashOopsSignature(frames) : name,
      raw: (report || reason || '').slice(0, 2000),
    });
  }
  return entries;
}

function parseVarCrash(dir: string): CrashEntry[] {
  const entries: CrashEntry[] = [];
  if (!fs.existsSync(dir)) return entries;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return entries;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (!fs.statSync(full).isFile()) continue;
    const raw = readCrashSpoolFile(full, 65536);
    const frames = raw ? extractOopsFrames(raw) : [];
    entries.push({
      source: 'var-crash',
      id: name,
      timestamp: null,
      summary: name,
      match: frames.length ? matchKernelOops(frames, os.release()) : null,
      signature: frames.length ? hashOopsSignature(frames) : name,
      raw: (raw || '').slice(0, 2000),
    });
  }
  return entries;
}

function aggregateCrashEntries(all: CrashEntry[]) {
  const bySignature = new Map<string, CrashEntry & { count: number; actions: CrashAction[] }>();
  for (const e of all) {
    const sig = e.signature || e.summary;
    if (!bySignature.has(sig)) {
      bySignature.set(sig, { ...e, count: 1, actions: buildCrashActions(e) });
      continue;
    }
    const existing = bySignature.get(sig);
    if (existing) bySignature.set(sig, { ...existing, count: existing.count + 1 });
  }
  return [...bySignature.values()].sort((a, b) => (b.count || 1) - (a.count || 1));
}

export async function collectCrashSources({ journalLines = 800, cmd = null, kernelVersion = os.release() }: {
  readonly journalLines?: number;
  readonly cmd?: CommandRunner | null;
  readonly kernelVersion?: string;
} = {}) {
  const sources: CrashSourcesBucket = {
    journal: [], critJournal: [], abrt: [], varCrash: [], dmesg: [], coredumpctl: [],
  };

  if (cmd) await collectFromCommands(sources, cmd, journalLines, kernelVersion);

  sources.abrt = parseAbrtDir('/var/spool/abrt');
  sources.varCrash = parseVarCrash('/var/crash');

  const all = [...sources.journal, ...sources.critJournal, ...sources.abrt, ...sources.varCrash, ...sources.dmesg];
  const entries = aggregateCrashEntries(all);
  const topMatch = entries.find(e => e.match?.matched)?.match ?? null;

  return {
    sources,
    entries,
    totalRaw: all.length,
    oopsMatch: topMatch,
    timeline: unifyCrashTimeline([
      entries,
      sources.coredumpctl.map(c => ({ ...c, source: 'coredumpctl' })),
    ]).slice(0, 30),
  };
}
