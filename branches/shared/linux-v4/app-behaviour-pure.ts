// Application behaviour profiling — features 101–110.
// Pure + shared decls (async collectors live in app-behaviour-intelligence.ts).

export function parseProcStat(statLine = '') {
  // /proc/pid/stat: fields after comm are space-separated; comm is in parens
  const m = /^\d+\s+\((.*)\)\s+(.*)$/.exec(String(statLine).trim());
  if (!m) return null;
  const rest = m[2].split(/\s+/);
  // field 38 (1-based) = processor; after state at rest[0], processor is rest[36]
  const processor = Number.parseInt(rest[36] ?? '', 10);
  const numThreads = Number.parseInt(rest[17] ?? '', 10);
  const vsize = Number.parseInt(rest[20] ?? '', 10);
  const rss = Number.parseInt(rest[21] ?? '', 10);
  return {
    comm: m[1],
    state: rest[0],
    processor: Number.isFinite(processor) ? processor : null,
    numThreads: Number.isFinite(numThreads) ? numThreads : null,
    vsize,
    rssPages: rss,
  };
}

export function classifyIpc(instructions: unknown, cycles: unknown) {
  const ins = Number(instructions);
  const cyc = Number(cycles);
  if (!Number.isFinite(ins) || !Number.isFinite(cyc) || cyc <= 0) {
    return { ipc: null, class: 'unknown' };
  }
  const ipc = ins / cyc;
  let cls = 'balanced';
  if (ipc < 1.0) cls = 'memory-bound';
  else if (ipc > 2.0) cls = 'compute-bound';
  return { ipc: Number(ipc.toFixed(3)), class: cls };
}

function isSsDataLine(trimmed: string): boolean {
  if (!trimmed || /^(Netid|State)\b/i.test(trimmed)) return false;
  const hasState = /ESTAB|LISTEN|SYN-SENT|TIME-WAIT|CLOSE-WAIT|FIN-WAIT/i.test(trimmed);
  const hasAddr = /\d+\.\d+\.\d+\.\d+|\[::|[0-9a-f:]+:\d+/i.test(trimmed);
  return hasState || hasAddr;
}

function matchesPid(trimmed: string, pid: number | string | null): boolean {
  if (pid == null) return true;
  const n = Number.parseInt(String(pid), 10);
  if (!Number.isFinite(n)) return true;
  return trimmed.includes(`pid=${n}`) || trimmed.includes(`,${n},`) || trimmed.includes(`pid=${n},`);
}

function connectionFromSsLine(trimmed: string) {
  const peer = /(\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\]):(\d+)\s*$/i.exec(trimmed)
    ?? /\s+(\S+):(\d+)\s+users:/i.exec(trimmed);
  const cols = trimmed.split(/\s+/);
  const local = cols[3] ?? null;
  const remote = cols[4] ?? null;
  if (remote && remote !== '*:*' && !remote.startsWith('0.0.0.0')) {
    return { local, remote, line: trimmed.slice(0, 200) };
  }
  if (peer) return { remote: `${peer[1]}:${peer[2]}`, line: trimmed.slice(0, 200) };
  return null;
}

export function parseSsProcessConnections(text = '', pid: number | string | null = null) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!isSsDataLine(trimmed) || !matchesPid(trimmed, pid)) continue;
    const row = connectionFromSsLine(trimmed);
    if (row) rows.push(row);
  }
  return rows.slice(0, 50);
}

export function buildFingerprintTemplate(processName = 'target') {
  return {
    processName,
    dimensions: ['syscalls', 'files', 'network', 'cpu_pattern'],
    tools: ['strace -c', 'bpftrace', 'perf record', 'ss -tp'],
    storeAs: `~/.config/performance-mode-manager/app-fingerprints/${processName}.json`,
  };
}
