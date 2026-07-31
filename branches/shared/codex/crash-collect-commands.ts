// Command-backed crash collectors (journal, coredumpctl, dmesg).

import {
  matchKernelOops,
  hashOopsSignature,
} from './oops-pattern-database.js';
import {
  extractOopsFrames,
  extractJournalLineTimestamp,
  parseCrashJournal,
  parseCoredumpctlList,
  parseCrashTimestamp,
  type CrashEntry,
} from './crash-intelligence.js';

type CommandRunner = (binary: string, args: readonly string[]) => Promise<string | null>;

export interface CrashSourcesBucket {
  journal: CrashEntry[];
  critJournal: CrashEntry[];
  abrt: CrashEntry[];
  varCrash: CrashEntry[];
  dmesg: CrashEntry[];
  coredumpctl: CrashEntry[];
}

function parseJournalOops(text: string, kernelVersion: string): CrashEntry[] {
  const entries: CrashEntry[] = [];
  const blocks = text.split(/\n(?=\w{3} \d{1,2} \d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}T)/);
  for (const block of blocks) {
    if (!/Call Trace|Oops|BUG:|Unable to handle|general protection fault/i.test(block)) continue;
    const frames = extractOopsFrames(block);
    const match = matchKernelOops(frames, kernelVersion);
    const firstLine = block.split('\n').find(l => l.trim()) || '';
    entries.push({
      source: 'journal',
      timestamp: extractJournalLineTimestamp(firstLine) ?? null,
      summary: firstLine.slice(0, 120),
      match,
      signature: hashOopsSignature(frames),
      raw: block.slice(0, 4000),
    });
  }
  return entries;
}

function parseDmesgOops(text: string, kernelVersion: string): CrashEntry[] {
  const entries: CrashEntry[] = [];
  const parts = text.split(/\n(?=\[\s*\d+\.\d+\])/);
  for (const part of parts) {
    if (!/Oops|BUG:|Call Trace|Unable to handle/i.test(part)) continue;
    const frames = extractOopsFrames(part);
    entries.push({
      source: 'dmesg',
      timestamp: null,
      summary: part.split('\n')[0]?.slice(0, 120) || 'dmesg oops',
      match: matchKernelOops(frames, kernelVersion),
      signature: hashOopsSignature(frames),
      raw: part.slice(0, 4000),
    });
  }
  return entries;
}

async function collectDmesg(cmd: CommandRunner, kernelVersion: string): Promise<CrashEntry[]> {
  try {
    const stdout = await cmd('dmesg', ['-T']);
    return parseDmesgOops(stdout ?? '', kernelVersion);
  } catch {
    try {
      const stdout = await cmd('dmesg', []);
      return parseDmesgOops(stdout ?? '', kernelVersion);
    } catch {
      return [];
    }
  }
}

export async function collectFromCommands(
  sources: CrashSourcesBucket,
  cmd: CommandRunner,
  journalLines: number,
  kernelVersion: string,
): Promise<void> {
  try {
    const stdout = await cmd('journalctl', ['-k', '-p', 'err', '--no-pager', '-n', String(journalLines)]);
    sources.journal = parseJournalOops(stdout ?? '', kernelVersion);
  } catch { /* optional */ }

  try {
    const stdout = await cmd('journalctl', ['-p', 'crit', '--no-pager', '-n', '120', '--output=short-iso']);
    sources.critJournal = parseCrashJournal(stdout ?? '').map((e, i) => ({
      ...e,
      timestamp: extractJournalLineTimestamp(e.raw) ?? Date.now() - i * 1000,
      summary: e.comm ? `${e.comm} ${e.signal ?? 'crash'}` : e.raw?.slice(0, 80),
      signature: `${e.comm ?? 'unknown'}:${e.signal ?? 'crit'}`,
    }));
  } catch { /* optional */ }

  try {
    const stdout = await cmd('coredumpctl', ['list', '--no-pager']);
    sources.coredumpctl = parseCoredumpctlList(stdout ?? '').map(row => ({
      ...row,
      source: 'coredumpctl',
      timestamp: parseCrashTimestamp(row.time),
      summary: `${row.comm} ${row.signal}`,
      signature: `coredump:${row.comm}:${row.signal}`,
    }));
  } catch { /* optional */ }

  sources.dmesg = await collectDmesg(cmd, kernelVersion);
}
