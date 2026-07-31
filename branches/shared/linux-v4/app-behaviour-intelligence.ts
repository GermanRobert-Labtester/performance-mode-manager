// Application behaviour profiling — features 101–110.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';
import {
  parseProcStat,
  classifyIpc,
  parseSsProcessConnections,
  buildFingerprintTemplate,
} from './app-behaviour-pure.js';
export * from './app-behaviour-pure.js';

type MemSample = {
  pid: number;
  name: string;
  rssKb: number;
  swapKb: number;
  class: string;
};

type AffinitySample = {
  pid: number;
  name: string;
  lastCpu: number;
  threads: number | null;
};

type IpcSample = {
  ipc: number | null;
  class: string;
  branchMissRate: number | null;
  branches: number | null;
  branchMisses: number | null;
};

async function sampleProcessMetrics(pids: readonly number[]) {
  const memSamples: MemSample[] = [];
  const affinity: AffinitySample[] = [];
  for (const pid of pids.slice(0, 20)) {
    const status = await readProcPid(pid, 'status');
    const stat = await readProcPid(pid, 'stat');
    const name = /Name:\s*(\S+)/i.exec(status ?? '')?.[1] ?? String(pid);
    const rss = /VmRSS:\s*(\d+)/i.exec(status ?? '')?.[1];
    const swap = /VmSwap:\s*(\d+)/i.exec(status ?? '')?.[1];
    const parsed = parseProcStat(stat ?? '');
    if (rss) {
      const rssKb = Number.parseInt(rss, 10);
      const swapKb = swap ? Number.parseInt(swap, 10) : 0;
      let cls = 'allocation-stable';
      if (swapKb > 0) cls = 'pressure';
      else if (rssKb > 500_000) cls = 'allocation-heavy';
      memSamples.push({ pid, name, rssKb, swapKb, class: cls });
    }
    if (parsed?.processor != null) {
      affinity.push({ pid, name, lastCpu: parsed.processor, threads: parsed.numThreads });
    }
  }
  return { memSamples, affinity };
}

async function samplePerfIpc(): Promise<IpcSample | null> {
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
    if (!(ins || cyc || bm || br)) return null;
    const ipcSample: IpcSample = {
      ...classifyIpc(ins, cyc),
      branchMissRate: null,
      branches: br ? Number(br) : null,
      branchMisses: bm ? Number(bm) : null,
    };
    if (bm && br && Number(br) > 0) {
      ipcSample.branchMissRate = Number((Number(bm) / Number(br)).toFixed(4));
    }
    return ipcSample;
  } catch {
    return null;
  }
}

function buildAppBehaviourFeatures(
  options: { readonly processName?: string },
  memSamples: MemSample[],
  affinity: AffinitySample[],
  conns: ReturnType<typeof parseSsProcessConnections>,
  ipcSample: IpcSample | null,
) {
  const heavyCount = memSamples.filter(m => m.class === 'allocation-heavy').length;
  const branchStatus = ipcSample?.branchMissRate != null
    ? (ipcSample.branchMissRate > 0.05 ? 'warning' : 'ok')
    : 'info';
  return {
    101: guidanceFeature(
      'info',
      buildFingerprintTemplate(options.processName ?? 'app'),
      'Application fingerprint builder: baseline syscalls/files/net/CPU (guidance)',
      ['Run strace -c and ss -tp while exercising app; store baseline for anomaly compare'],
    ),
    102: guidanceFeature(
      'info',
      { tool: 'fanotify / inotify', window: '10 minutes', output: 'heatmap by directory' },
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
      { samples: memSamples.slice(0, 15), heavy: memSamples.filter(m => m.class === 'allocation-heavy').slice(0, 5) },
      memSamples.length
        ? `Memory patterns: ${heavyCount} allocation-heavy in sample`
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
      branchStatus,
      { sample: ipcSample, threshold: 0.05, event: 'branch-misses/branches via perf stat' },
      ipcSample?.branchMissRate != null
        ? `Branch mispredict sample rate ${(ipcSample.branchMissRate * 100).toFixed(2)}%`
        : 'perf branch-miss sample unavailable (permissions or tool)',
      (ipcSample?.branchMissRate ?? 0) > 0.05 ? ['Investigate indirect branches / unpredictable control flow'] : [],
    ),
    107: makeFeature(
      affinity.length ? 'ok' : 'info',
      { samples: affinity.slice(0, 20), note: 'last CPU from /proc/pid/stat field 39 (processor)' },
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
      { tools: ['perf probe', 'perf record', 'perf script'], resolution: 'microsecond histogram for hot functions' },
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
}

export async function collectAppBehaviourIntelligence(options: {
  readonly pid?: unknown;
  readonly processName?: string;
} = {}) {
  try {
    const targetPid = options.pid ? Number.parseInt(String(options.pid), 10) : null;
    const pids = targetPid ? [targetPid] : await listProcPids({ max: 40 });
    const { memSamples, affinity } = await sampleProcessMetrics(pids);
    const ss = await cmd('ss', ['-tpn'], 6_000);
    const conns = parseSsProcessConnections(ss ?? '');
    const ipcSample = await samplePerfIpc();
    const features = buildAppBehaviourFeatures(options, memSamples, affinity, conns, ipcSample);
    return {
      available: memSamples.length > 0 || conns.length > 0 || affinity.length > 0,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
