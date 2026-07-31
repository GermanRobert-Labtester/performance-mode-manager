// ccache, build parallelism, coredumps, debug symbols, perf templates, env leak detection.

import { parseCcacheStats, adviseCcache } from './compiler-cache-intelligence.js';

export { parseCcacheStats, adviseCcache };

export function adviseBuildParallelism({
  cores = 4,
  ramMb = 8192,
  ioBound = false,
}: { cores?: number; ramMb?: number; ioBound?: boolean } = {}) {
  const memBased = Math.max(1, Math.floor(ramMb / 2048));
  const recommended = ioBound ? Math.max(1, Math.floor(cores / 2)) : Math.min(cores, memBased);
  return {
    cores,
    ramMb,
    recommended,
    ioBound,
    command: `make -j${recommended}`,
    reason: ioBound
      ? 'I/O-bound build — lower parallelism reduces disk contention.'
      : `RAM allows ~${memBased} concurrent link jobs; capped at ${cores} cores.`,
  };
}

export function parseCoredumpctlList(text: unknown) {
  const dumps: Array<{
    time: string;
    pid: number;
    uid: string;
    signal: string;
    binary: string;
    debugCmd: string;
  }> = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    const [date, time, pidText, uid, signal] = cols;
    const missingCols = !date || !time || !pidText;
    const missingMeta = !uid || !signal;
    if (missingCols || missingMeta) continue;
    dumps.push({
      time: `${date} ${time}`,
      pid: Number.parseInt(pidText, 10),
      uid,
      signal,
      binary: cols.slice(5).join(' '),
      debugCmd: `coredumpctl debug ${pidText}`,
    });
  }
  return dumps.slice(0, 20);
}

export function checkDebugSymbolsAvailable({
  addr2lineOutput = '',
  binary = '',
}: { addr2lineOutput?: string; binary?: string } = {}) {
  const available = /:\s*\??:\d+|\.c:\d+/.test(addr2lineOutput) && !/\?\?/.test(addr2lineOutput);
  return {
    binary,
    available,
    installHint: available ? null : `Install debuginfo: debuginfo-install ${binary} (Fedora) or dbgsym package (Debian).`,
  };
}

export const PERF_STAT_TEMPLATES = Object.freeze([
  { id: 'cache-misses', events: 'cache-references,cache-misses', explain: 'L1/L2 cache efficiency' },
  { id: 'branch', events: 'branches,branch-misses', explain: 'Branch prediction quality' },
  { id: 'ipc', events: 'instructions,cycles', explain: 'Instructions per cycle (IPC)' },
  { id: 'tlb', events: 'dTLB-loads,dTLB-load-misses', explain: 'TLB miss rate — hugepage hint' },
  { id: 'context-switches', events: 'context-switches,cpu-migrations', explain: 'Scheduler overhead' },
] as const);

export function buildPerfStatCommand(templateId: unknown, binary: string = '') {
  const fallback = { id: 'cache-misses', events: 'cache-references,cache-misses', explain: 'L1/L2 cache efficiency' } as const;
  const tpl = PERF_STAT_TEMPLATES.find(t => t.id === templateId) ?? fallback;
  return {
    ...tpl,
    command: `perf stat -e ${tpl.events} -- ${binary || '<command>'}`,
  };
}

const SECRET_PATTERNS = [
  /password/i, /secret/i, /token/i, /api[_-]?key/i, /bearer/i, /private[_-]?key/i,
];

export function detectEnvLeaks(environLines: readonly string[] = []) {
  const flagged: Array<{ key: string; preview: string; risk: 'high' }> = [];
  for (const line of environLines) {
    const [key, ...rest] = line.split('=');
    const value = rest.join('=');
    if (!key) continue;
    if (SECRET_PATTERNS.some(p => p.test(key) || p.test(value.slice(0, 20)))) {
      flagged.push({
        key,
        preview: value.length > 8 ? `${value.slice(0, 4)}…${value.slice(-2)}` : '***',
        risk: 'high',
      });
    }
  }
  return { flagged, count: flagged.length, level: flagged.length > 0 ? 'warning' : 'ok' };
}

export function summarizeStraceSession(text: unknown) {
  const summary: Record<string, number> = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\d+(?:\.\d+)?)%\s+(\S+)/.exec(line);
    if (match?.[2] && match[1]) summary[match[2]] = Number.parseFloat(match[1]);
  }
  const top = Object.entries(summary).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { top, totalSyscalls: Object.keys(summary).length };
}
