// Memory management: OOM, sysctl, THP, hugepages, slab, zswap/zram, PSI, cgroup, KSM.

import { parseMemoryPsi, classifyMemoryPressure } from './memory-intelligence.js';

export const OOM_RISK_BANDS = Object.freeze([
  { id: 'immune', minScore: 0, maxScore: 0, label: 'Immune', oomScoreAdj: -1000 },
  { id: 'protected', minScore: 1, maxScore: 200, label: 'Protected', oomScoreAdj: -500 },
  { id: 'normal', minScore: 201, maxScore: 600, label: 'Normal', oomScoreAdj: 0 },
  { id: 'elevated', minScore: 601, maxScore: 800, label: 'Elevated risk', oomScoreAdj: null },
  { id: 'critical', minScore: 801, maxScore: 1000, label: 'Kill likely', oomScoreAdj: null },
]);

export const OOM_PROTECTION_LEVELS = Object.freeze({
  soft: { oomScoreAdjust: -200, label: 'Soft protection' },
  hard: { oomScoreAdjust: -500, label: 'Hard protection' },
  immune: { oomScoreAdjust: -1000, label: 'OOM immune' },
});

export function classifyOomRiskBand(oomScore) {
  const score = Number.parseInt(oomScore, 10);
  if (!Number.isFinite(score)) return { id: 'unknown', label: 'Unknown' };
  for (const band of OOM_RISK_BANDS) {
    if (score >= band.minScore && score <= band.maxScore) return band;
  }
  return OOM_RISK_BANDS[OOM_RISK_BANDS.length - 1];
}

export function buildOomScoreDashboard(processes = []) {
  const rows = processes
    .map(proc => {
      const score = Number.parseInt(proc.oomScore, 10);
      const adj = Number.parseInt(proc.oomScoreAdj, 10);
      const band = classifyOomRiskBand(score);
      return {
        pid: proc.pid,
        comm: proc.comm ?? proc.name,
        oomScore: Number.isFinite(score) ? score : null,
        oomScoreAdj: Number.isFinite(adj) ? adj : null,
        rssMb: proc.rssMb ?? null,
        band: band.id,
        bandLabel: band.label,
      };
    })
    .filter(row => Number.isFinite(row.oomScore))
    .sort((a, b) => (b.oomScore ?? 0) - (a.oomScore ?? 0));
  return { rows, topKillCandidates: rows.slice(0, 15) };
}

export function parseOomKillDmesgLine(line) {
  const text = String(line ?? '');
  const killed = /Killed process (\d+) \(([^)]+)\) total-vm:(\d+)kB, anon-rss:(\d+)kB/.exec(text);
  if (killed) {
    return {
      pid: Number.parseInt(killed[1], 10),
      comm: killed[2],
      totalVmKb: Number.parseInt(killed[3], 10),
      anonRssKb: Number.parseInt(killed[4], 10),
      source: 'dmesg',
      raw: text.slice(0, 240),
    };
  }
  const oomKill = /oom-kill:.*task_mem=(\d+).*process=(\d+).*comm=([^\s]+).*oom_score_adj=(-?\d+)/.exec(text);
  if (oomKill) {
    return {
      pid: Number.parseInt(oomKill[2], 10),
      comm: oomKill[3],
      taskMemKb: Number.parseInt(oomKill[1], 10),
      oomScoreAdj: Number.parseInt(oomKill[4], 10),
      source: 'oom-kill',
      raw: text.slice(0, 240),
    };
  }
  const invoked = /invoked oom-killer/.exec(text);
  if (invoked) return { type: 'invoked', source: 'oom-killer', raw: text.slice(0, 120) };
  const freed = /Freed (\d+)kB/.exec(text);
  if (freed) return { type: 'freed', freedKb: Number.parseInt(freed[1], 10), raw: text.slice(0, 120) };
  return null;
}

export function buildOomEventTimeline(lines = []) {
  const events = [];
  let lastInvoked = null;
  for (const line of lines) {
    const ev = parseOomKillDmesgLine(line);
    if (!ev) continue;
    if (ev.type === 'invoked') {
      lastInvoked = { timestamp: events.length, raw: ev.raw };
      events.push({ ...ev, id: `invoked-${events.length}` });
    } else if (ev.type === 'freed') {
      events.push({ ...ev, id: `freed-${events.length}`, triggeredBy: lastInvoked });
    } else if (ev.pid) {
      events.push({ ...ev, id: `kill-${ev.pid}-${events.length}`, triggeredBy: lastInvoked });
    }
  }
  const victims = events.filter(e => e.pid);
  return { events, victims, total: victims.length };
}

export function suggestOomProtectionDropin(serviceName, level = 'soft') {
  const svc = String(serviceName ?? '').replace(/\.service$/, '');
  const cfg = OOM_PROTECTION_LEVELS[level] ?? OOM_PROTECTION_LEVELS.soft;
  return {
    service: `${svc}.service`,
    level,
    dropinPath: `/etc/systemd/system/${svc}.service.d/oom-protect.conf`,
    contents: `[Service]\nOOMScoreAdjust=${cfg.oomScoreAdjust}\n`,
    commands: [
      `systemctl edit ${svc}.service`,
      `# Add: OOMScoreAdjust=${cfg.oomScoreAdjust}`,
      `systemctl daemon-reload`,
      `systemctl restart ${svc}.service`,
    ],
    label: cfg.label,
    oomScoreAdjust: cfg.oomScoreAdjust,
  };
}

export function adviseOvercommitPolicy({ overcommitMemory = 0, overcommitRatio = 50, ramMb = 0, swapMb = 0 } = {}) {
  const mode = Number.parseInt(overcommitMemory, 10);
  const modes = {
    0: 'Heuristic overcommit — kernel denies obviously impossible allocations.',
    1: 'Always overcommit — never deny allocations (risky on memory-bound hosts).',
    2: 'Strict overcommit — total virtual memory capped by RAM + swap × ratio.',
  };
  const risk = mode === 1 ? 'high' : mode === 2 && swapMb < ramMb * 0.5 ? 'elevated' : 'moderate';
  const suggestions = [];
  if (mode === 1) suggestions.push('Consider vm.overcommit_memory=0 unless you run containers with hard memory limits.');
  if (mode === 2) {
    const suggestedRatio = Math.min(100, Math.round((swapMb / Math.max(ramMb, 1)) * 100));
    if (suggestedRatio !== overcommitRatio) {
      suggestions.push(`vm.overcommit_ratio=${suggestedRatio} better matches swap/RAM ratio.`);
    }
  }
  return {
    mode,
    modeLabel: modes[mode] ?? modes[0],
    overcommitRatio,
    risk,
    suggestions,
    suggestedRatio: mode === 2 ? Math.min(100, Math.round((swapMb / Math.max(ramMb, 1)) * 100)) : null,
  };
}

const WORKLOAD_SWAPPINESS = Object.freeze({
  desktop: 60,
  database: 10,
  container_host: 30,
  compile_farm: 40,
  zram: 180,
});

export function detectWorkloadClass(hints = {}) {
  if (hints.zramActive) return 'zram';
  if (hints.dockerRunning || hints.containerCount > 2) return 'container_host';
  if (hints.postgresRunning || hints.mysqlRunning) return 'database';
  if (hints.compileProcesses > 2) return 'compile_farm';
  return 'desktop';
}

export function recommendSwappiness({ current = 60, workload = 'desktop', psSwapIn = 0, psSwapOut = 0 } = {}) {
  const recommended = WORKLOAD_SWAPPINESS[workload] ?? WORKLOAD_SWAPPINESS.desktop;
  const swapIoCost = psSwapIn + psSwapOut;
  const costLabel = swapIoCost > 5000 ? 'high' : swapIoCost > 1000 ? 'moderate' : 'low';
  return {
    current,
    recommended,
    workload,
    swapIoCost,
    costLabel,
    shouldChange: current !== recommended,
    reason: current !== recommended
      ? `Workload class "${workload}" typically uses vm.swappiness=${recommended}.`
      : 'Swappiness matches workload profile.',
  };
}

export function adviseDirtyRatios({ dirtyRatio = 20, dirtyBackgroundRatio = 10, writeBurstMb = 0 } = {}) {
  const suggestions = [];
  let profile = 'balanced';
  if (writeBurstMb > 512) {
    profile = 'throughput';
    if (dirtyRatio < 30) suggestions.push('Raise vm.dirty_ratio toward 30–40 for large write bursts.');
    if (dirtyBackgroundRatio < 15) suggestions.push('Raise vm.dirty_background_ratio to start writeback earlier.');
  } else if (writeBurstMb < 64) {
    profile = 'latency';
    if (dirtyRatio > 15) suggestions.push('Lower vm.dirty_ratio toward 10–15 to reduce I/O latency spikes.');
  }
  return {
    dirtyRatio,
    dirtyBackgroundRatio,
    profile,
    suggestions,
    simulatedLatencyMs: dirtyRatio > 25 ? 'higher-burst-tolerance' : 'lower-latency',
  };
}

export function analyzeHugepageSizing({ meminfo = '', cpuinfo = '', numaNodes = 1 } = {}) {
  const hugePagesTotal = Number.parseInt(/HugePages_Total:\s+(\d+)/.exec(meminfo)?.[1] ?? '0', 10);
  const hugePagesFree = Number.parseInt(/HugePages_Free:\s+(\d+)/.exec(meminfo)?.[1] ?? '0', 10);
  const hugepagesizeKb = Number.parseInt(/Hugepagesize:\s+(\d+)/.exec(meminfo)?.[1] ?? '2048', 10);
  const has1G = /pdpe1gb|1GB|1gb/i.test(cpuinfo);
  const has2M = hugepagesizeKb === 2048 || /pdpe1gb|pse/i.test(cpuinfo);
  const tlbBenefit = hugePagesFree > 0 ? 'moderate' : 'potential';
  return {
    hugePagesTotal,
    hugePagesFree,
    hugepagesizeKb,
    hugepagesizeMb: hugepagesizeKb / 1024,
    supports2M: has2M,
    supports1G: has1G,
    numaNodes,
    tlbBenefit,
    recommendation: hugePagesFree === 0 && numaNodes > 1
      ? 'Allocate hugepages per NUMA node for VM/database workloads.'
      : hugePagesFree === 0
        ? 'Consider nr_hugepages for KVM or DPDK workloads.'
        : 'Hugepages allocated — verify guest mapping.',
  };
}

export function adviseNumaHugepageAllocation({ nodeId = 0, freeMb = 0, requestedPages = 0, pageSizeMb = 1024 } = {}) {
  const neededMb = requestedPages * pageSizeMb;
  const canAllocate = freeMb >= neededMb * 1.1;
  return {
    nodeId,
    freeMb,
    requestedPages,
    pageSizeMb,
    canAllocate,
    reason: canAllocate
      ? `Node ${nodeId} has enough contiguous memory for ${requestedPages} × ${pageSizeMb}MB pages.`
      : `Node ${nodeId} may fail runtime allocation — only ${freeMb}MB free, need ~${neededMb}MB.`,
    sysfsPath: `/sys/devices/system/node/node${nodeId}/hugepages/hugepages-${pageSizeMb}MB/nr_hugepages`,
  };
}

const THP_VMSTAT_KEYS = [
  'thp_fault_alloc', 'thp_collapse_alloc', 'thp_deferred_split', 'thp_split_page',
  'thp_zero_page_alloc', 'thp_zero_page_alloc_failed',
];

export function parseThpVmstat(text) {
  const stats = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+)/.exec(line.trim());
    if (!match) continue;
    if (THP_VMSTAT_KEYS.includes(match[1])) stats[match[1]] = Number.parseInt(match[2], 10);
  }
  return stats;
}

export function summarizeThpActivity(vmstat = {}, processThp = []) {
  const faults = vmstat.thp_fault_alloc ?? 0;
  const splits = vmstat.thp_split_page ?? 0;
  const ratio = faults > 0 ? splits / faults : 0;
  const thrashing = ratio > 0.3 && splits > 100;
  return {
    vmstat,
    thrashing,
    topProcesses: processThp.slice(0, 10),
    hint: thrashing
      ? 'High THP split rate — workload may not benefit from transparent hugepages.'
      : faults > 0 ? 'THP actively allocating — monitor for latency spikes.' : 'Low THP activity.',
  };
}

export function computeMinFreeKbytesSafety({ minFreeKbytes = 0, ramMb = 0, numaNodes = 1 } = {}) {
  const ramKb = ramMb * 1024;
  const recommended = Math.max(
    67584,
    Math.round(ramKb * 0.01),
    numaNodes * 32768,
  );
  const current = Number.parseInt(minFreeKbytes, 10);
  const safe = current >= recommended * 0.8;
  return {
    current,
    recommended,
    safe,
    level: safe ? 'ok' : current < recommended * 0.5 ? 'critical' : 'warning',
    message: safe
      ? 'min_free_kbytes reserve is adequate for allocation bursts.'
      : `Raise vm.min_free_kbytes toward ${recommended} to avoid direct-reclaim stalls.`,
  };
}

export function parseSlabinfo(text, limit = 10) {
  const lines = String(text ?? '').trim().split('\n').slice(2);
  const caches = [];
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 6) continue;
    const name = cols[0];
    const activeObjs = Number.parseInt(cols[1], 10);
    const numObjs = Number.parseInt(cols[2], 10);
    const objsize = Number.parseInt(cols[3], 10);
    const objperslab = Number.parseInt(cols[4], 10);
    const pagesperslab = Number.parseInt(cols[5], 10);
    const sizeKb = Number.isFinite(numObjs) && Number.isFinite(objsize)
      ? Math.round((numObjs * objsize) / 1024)
      : 0;
    caches.push({ name, activeObjs, numObjs, objsize, sizeKb, pagesperslab, objperslab });
  }
  caches.sort((a, b) => b.sizeKb - a.sizeKb);
  const top = caches.slice(0, limit);
  const unusual = top.filter(c => c.numObjs > 0 && c.activeObjs / c.numObjs < 0.1 && c.sizeKb > 1024);
  return { top, unusual, totalCaches: caches.length };
}

export function analyzeZswapZramPolicy({ zswapEnabled = false, zswapParams = {}, zramDevices = [] } = {}) {
  const advice = [];
  if (zswapEnabled && zramDevices.length > 0) {
    advice.push('zswap and zram both active — disable one to avoid competing swap layers.');
  }
  const maxPool = zswapParams.max_pool_percent;
  if (Number.isFinite(maxPool) && maxPool > 50) {
    advice.push(`zswap max_pool_percent=${maxPool} is high — may retain too much compressed data in RAM.`);
  }
  return {
    zswapEnabled,
    zswapParams,
    zramDevices,
    advice,
    backends: [
      ...(zswapEnabled ? ['zswap'] : []),
      ...zramDevices.map(d => d.name ?? 'zram'),
    ],
  };
}

export function classifyMemoryPressureEvents(psiText) {
  const psi = typeof psiText === 'string' ? parseMemoryPsi(psiText) : psiText;
  const classified = classifyMemoryPressure(psi);
  const notifications = [];
  if (classified.level === 'critical' || classified.level === 'warning') {
    notifications.push({
      level: classified.level,
      title: 'Memory pressure detected',
      suggestions: classified.suggestions,
      psi: parseMemoryPsi ? psi : null,
    });
  }
  return { ...classified, notifications };
}

export function parseCgroupMemoryLimits(cgroups = []) {
  return cgroups.map(cg => {
    const current = Number.parseInt(cg.memoryCurrent, 10);
    const high = Number.parseInt(cg.memoryHigh, 10);
    const max = Number.parseInt(cg.memoryMax, 10);
    const swapMax = Number.parseInt(cg.memorySwapMax, 10);
    const usagePct = Number.isFinite(max) && max > 0 && Number.isFinite(current)
      ? Math.round((current / max) * 100)
      : null;
    return {
      path: cg.path,
      name: cg.name,
      memoryCurrent: current,
      memoryHigh: high,
      memoryMax: max,
      memorySwapMax: swapMax,
      usagePct,
      nearLimit: usagePct != null && usagePct >= 85,
    };
  });
}

export function parseKsmStats(text) {
  const read = key => Number.parseInt(new RegExp(`^${key}\\s+(\\d+)`, 'm').exec(String(text))?.[1] ?? '', 10);
  const pagesShared = read('pages_shared');
  const pagesSharing = read('pages_sharing');
  const pagesUnshared = read('pages_unshared');
  const pagesVolatile = read('pages_volatile');
  const fullScans = read('full_scans');
  const run = read('run');
  const sleepMillisecs = read('sleep_millisecs');
  const pagesToScan = read('pages_to_scan');
  const sharedMb = Number.isFinite(pagesShared) ? Math.round((pagesShared * 4096) / (1024 * 1024)) : null;
  return {
    run: run === 1,
    pagesShared,
    pagesSharing,
    pagesUnshared,
    pagesVolatile,
    fullScans,
    sleepMillisecs,
    pagesToScan,
    sharedMb,
    useful: Number.isFinite(pagesSharing) && pagesSharing > 1000,
  };
}