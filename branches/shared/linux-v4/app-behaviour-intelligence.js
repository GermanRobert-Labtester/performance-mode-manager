// Application behaviour profiling — features 101–110.

import {
  cmd, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';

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

export function classifyIpc(instructions, cycles) {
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

export function parseSsProcessConnections(text = '', pid = null) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^(Netid|State)\b/i.test(trimmed)) continue;
    if (!/ESTAB|LISTEN|SYN-SENT|TIME-WAIT|CLOSE-WAIT|FIN-WAIT/i.test(trimmed)
      && !/\d+\.\d+\.\d+\.\d+|\[::|[0-9a-f:]+:\d+/i.test(trimmed)) {
      continue;
    }
    if (pid != null) {
      const n = Number.parseInt(pid, 10);
      if (Number.isFinite(n)
        && !trimmed.includes(`pid=${n}`)
        && !trimmed.includes(`,${n},`)
        && !trimmed.includes(`pid=${n},`)) {
        continue;
      }
    }
    const peer = /(\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\]):(\d+)\s*$/i.exec(trimmed)
      ?? /\s+(\S+):(\d+)\s+users:/i.exec(trimmed);
    const cols = trimmed.split(/\s+/);
    const local = cols[3] ?? null;
    const remote = cols[4] ?? null;
    if (remote && remote !== '*:*' && !remote.startsWith('0.0.0.0')) {
      rows.push({ local, remote, line: trimmed.slice(0, 200) });
    } else if (peer) {
      rows.push({ remote: `${peer[1]}:${peer[2]}`, line: trimmed.slice(0, 200) });
    }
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

export async function collectAppBehaviourIntelligence(options = {}) {
  try {
    const targetPid = options.pid ? Number.parseInt(options.pid, 10) : null;
    const pids = targetPid ? [targetPid] : await listProcPids({ max: 40 });

    // Memory patterns from smaps_rollup samples
    const memSamples = [];
    const affinity = [];
    for (const pid of pids.slice(0, 20)) {
      const status = await readProcPid(pid, 'status');
      const stat = await readProcPid(pid, 'stat');
      const name = /Name:\s*(\S+)/i.exec(status ?? '')?.[1] ?? String(pid);
      const rss = /VmRSS:\s*(\d+)/i.exec(status ?? '')?.[1];
      const swap = /VmSwap:\s*(\d+)/i.exec(status ?? '')?.[1];
      const parsed = parseProcStat(stat ?? '');
      if (rss) {
        memSamples.push({
          pid,
          name,
          rssKb: Number.parseInt(rss, 10),
          swapKb: swap ? Number.parseInt(swap, 10) : 0,
          class: Number(swap) > 0 ? 'pressure' : Number(rss) > 500_000 ? 'allocation-heavy' : 'allocation-stable',
        });
      }
      if (parsed?.processor != null) {
        affinity.push({ pid, name, lastCpu: parsed.processor, threads: parsed.numThreads });
      }
    }

    const ss = await cmd('ss', ['-tpn'], 6_000);
    const conns = parseSsProcessConnections(ss ?? '');

    // perf stat writes counters to stderr; use a dedicated capture (no shell).
    let ipcSample = null;
    try {
      const { execFileAsync } = await import('../exec.js');
      const result = await execFileAsync(
        'perf',
        ['stat', '-e', 'instructions,cycles,branch-misses,branches', '--', 'true'],
        { timeout: 8_000, maxBuffer: 2 * 1024 * 1024 },
      ).catch(err => ({
        stdout: err?.stdout ?? '',
        stderr: err?.stderr ?? String(err?.message ?? ''),
      }));
      const perfOut = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      const ins = /([\d,]+)\s+instructions/i.exec(perfOut)?.[1]?.replace(/,/g, '');
      const cyc = /([\d,]+)\s+cycles/i.exec(perfOut)?.[1]?.replace(/,/g, '');
      const bm = /([\d,]+)\s+branch-misses/i.exec(perfOut)?.[1]?.replace(/,/g, '');
      const br = /([\d,]+)\s+branches/i.exec(perfOut)?.[1]?.replace(/,/g, '');
      if (ins || cyc || bm || br) {
        ipcSample = {
          ...classifyIpc(ins, cyc),
          branchMissRate: null,
          branches: br ? Number(br) : null,
          branchMisses: bm ? Number(bm) : null,
        };
        if (bm && br && Number(br) > 0) {
          ipcSample.branchMissRate = Number((Number(bm) / Number(br)).toFixed(4));
        }
      }
    } catch {
      ipcSample = null;
    }

    const features = {
      101: guidanceFeature(
        'info',
        buildFingerprintTemplate(options.processName ?? 'app'),
        'Application fingerprint builder: baseline syscalls/files/net/CPU (guidance)',
        ['Run strace -c and ss -tp while exercising app; store baseline for anomaly compare'],
      ),
      102: guidanceFeature(
        'info',
        {
          tool: 'fanotify / inotify',
          window: '10 minutes',
          output: 'heatmap by directory',
        },
        'Filesystem access heatmap via fanotify (guidance; requires CAP_SYS_ADMIN for full fanotify)',
        ['Sample open paths; cluster by parent directory'],
      ),
      103: makeFeature(
        conns.length ? 'ok' : 'info',
        { destinations: conns.slice(0, 30), sampleSize: conns.length },
        conns.length
          ? `Network destination map: ${conns.length} established/remote endpoint sample(s)`
          : 'No remote endpoints in ss -tpn sample',
        [],
      ),
      104: makeFeature(
        memSamples.length ? 'ok' : 'info',
        {
          samples: memSamples.slice(0, 15),
          heavy: memSamples.filter(m => m.class === 'allocation-heavy').slice(0, 5),
        },
        memSamples.length
          ? `Memory patterns: ${memSamples.filter(m => m.class === 'allocation-heavy').length} allocation-heavy in sample`
          : 'No VmRSS samples',
        [],
      ),
      105: guidanceFeature(
        'info',
        {
          cmd: 'ltrace -c -p <pid>  # sampling window then Ctrl-C',
          hotPaths: ['malloc/free churn', 'strlen in loops', 'regex recompile'],
        },
        'Library call frequency analyser (ltrace -c guidance)',
        ['Prefer short sampling windows on live PIDs'],
      ),
      106: makeFeature(
        ipcSample?.branchMissRate != null
          ? (ipcSample.branchMissRate > 0.05 ? 'warning' : 'ok')
          : 'info',
        {
          sample: ipcSample,
          threshold: 0.05,
          event: 'branch-misses/branches via perf stat',
        },
        ipcSample?.branchMissRate != null
          ? `Branch mispredict sample rate ${(ipcSample.branchMissRate * 100).toFixed(2)}%`
          : 'perf branch-miss sample unavailable (permissions or tool)',
        ipcSample?.branchMissRate > 0.05 ? ['Investigate indirect branches / unpredictable control flow'] : [],
      ),
      107: makeFeature(
        affinity.length ? 'ok' : 'info',
        {
          samples: affinity.slice(0, 20),
          note: 'last CPU from /proc/pid/stat field 39 (processor)',
        },
        affinity.length
          ? `CPU affinity profiler: ${affinity.length} process last-CPU sample(s)`
          : 'No processor field samples',
        ['Pin NUMA-sensitive workloads with taskset/cgroup cpuset if migration is excessive'],
      ),
      108: makeFeature(
        ipcSample?.ipc != null ? 'ok' : 'info',
        { sample: ipcSample, interpret: 'IPC<1 memory-bound; IPC>2 compute-bound' },
        ipcSample?.ipc != null
          ? `IPC sample ${ipcSample.ipc} (${ipcSample.class})`
          : 'IPC rate sample unavailable',
        ipcSample?.class === 'memory-bound' ? ['Prefer memory locality / hugepages over extra CPU pins'] : [],
      ),
      109: guidanceFeature(
        'info',
        {
          tools: ['perf probe', 'perf record', 'perf script'],
          resolution: 'microsecond histogram for hot functions',
        },
        'Application latency histogram via perf probe (guidance)',
        ['Add probes on request handlers; build latency histogram offline'],
      ),
      110: guidanceFeature(
        'info',
        {
          phases: ['ELF load', 'dynamic link', 'DT_INIT', 'first useful event'],
          tools: ['LD_DEBUG=files', 'strace -Tfe execve,openat'],
        },
        'Startup time decomposer: LD_DEBUG + strace -T phase breakdown (guidance)',
        ['Compare cold vs warm start; trim unused DSOs'],
      ),
    };

    return {
      available: memSamples.length > 0 || conns.length > 0 || affinity.length > 0,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
