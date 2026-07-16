// Memory compression intelligence — features 59–68 (zram, zswap, swap, oom_score_adj).

import {
  cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids,
} from './helpers.js';
import {
  parseZramctlOutput,
  parseProcSwaps,
  detectZswapZramConflict,
  zramVmTuningRecommendation,
  summarizeZramDevices,
  ZRAM_OPTIMAL_SWAPPINESS,
  ZRAM_OPTIMAL_PAGE_CLUSTER,
} from '../monitoring/memory-intelligence.js';
import {
  buildOomScoreDashboard,
  buildOomEventTimeline,
  suggestOomProtectionDropin,
  recommendSwappiness,
  detectWorkloadClass,
  classifyOomRiskBand,
} from '../monitoring/memory-management-intelligence.js';

export function parseZswapParameters({ enabled, maxPoolPercent, compressor, zpool } = {}) {
  return {
    enabled: enabled === 'Y',
    maxPoolPercent: Number.parseInt(maxPoolPercent ?? '', 10),
    compressor: compressor ?? null,
    zpool: zpool ?? null,
  };
}

export function scoreZramEffectiveness(devices = []) {
  const summary = summarizeZramDevices(devices);
  if (!summary) return { level: 'unavailable', avgCompRatio: null, deviceCount: 0 };
  const ratio = summary.avgCompRatio;
  const level = ratio != null && ratio < 1.5 ? 'warning' : ratio != null && ratio >= 2.5 ? 'ok' : 'info';
  return { ...summary, level };
}

export function parseProcessOomFields(statusText, scoreText, adjText) {
  const comm = /^Name:\s+(\S+)/m.exec(statusText ?? '')?.[1] ?? null;
  const rssKb = Number.parseInt(/^VmRSS:\s+(\d+)/m.exec(statusText ?? '')?.[1] ?? '0', 10);
  const oomScore = Number.parseInt(String(scoreText ?? '').trim(), 10);
  const oomScoreAdj = Number.parseInt(String(adjText ?? '').trim(), 10);
  return {
    comm,
    rssMb: Number.isFinite(rssKb) ? Math.round(rssKb / 1024) : null,
    oomScore: Number.isFinite(oomScore) ? oomScore : null,
    oomScoreAdj: Number.isFinite(oomScoreAdj) ? oomScoreAdj : null,
    band: classifyOomRiskBand(oomScore),
  };
}

export async function sampleProcessOomRows({ max = 64 } = {}) {
  const pids = samplePids(await listProcPids({ max: 512 }), 0.06, 12, max);
  const rows = [];
  for (const pid of pids) {
    const [status, score, adj] = await Promise.all([
      readProcPid(pid, 'status'),
      readProcPid(pid, 'oom_score'),
      readProcPid(pid, 'oom_score_adj'),
    ]);
    const parsed = parseProcessOomFields(status, score, adj);
    if (!Number.isFinite(parsed.oomScore)) continue;
    rows.push({ pid, ...parsed });
  }
  return rows.sort((a, b) => (b.oomScore ?? 0) - (a.oomScore ?? 0));
}

export async function inspectZramDevices() {
  const zramText = await cmd('zramctl', []);
  const devices = parseZramctlOutput(zramText ?? '');
  const available = zramText != null;
  return {
    available,
    features: {
      59: makeFeature(
        available ? (devices.length ? 'ok' : 'info') : 'unavailable',
        { devices, deviceCount: devices.length },
        available
          ? devices.length
            ? `${devices.length} zram device(s): ${devices.map(d => d.name).join(', ')}`
            : 'zramctl available but no active zram devices'
          : 'zramctl not available',
        devices.length === 0 ? ['Enable zram-generator or create zram devices for compressed swap'] : [],
      ),
    },
  };
}

export async function analyzeZramCompression() {
  const devices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const effectiveness = scoreZramEffectiveness(devices);
  const available = devices.length > 0;
  return {
    available,
    features: {
      60: makeFeature(
        available ? (effectiveness.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        effectiveness,
        available
          ? `zram avg compression ratio ${effectiveness.avgCompRatio?.toFixed?.(2) ?? 'n/a'} across ${effectiveness.deviceCount} device(s)`
          : 'No zram devices to analyze',
        effectiveness.level === 'warning'
          ? ['Low zram ratio — consider zstd or larger zram backing size']
          : [],
      ),
    },
  };
}

export async function detectZswapZramConflictFeature() {
  const zramDevices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const zswapEnabled = (await readSys('/sys/module/zswap/parameters/enabled')) === 'Y';
  const swaps = parseProcSwaps(await readSys('/proc/swaps'));
  const conflict = detectZswapZramConflict({ zramActive: zramDevices.length > 0, zswapEnabled, swapEntries: swaps });
  const available = zswapEnabled || zramDevices.length > 0 || swaps.length > 0;
  return {
    available,
    features: {
      61: makeFeature(
        available ? (conflict.conflict ? 'warning' : 'ok') : 'unavailable',
        conflict,
        conflict.conflict
          ? 'zswap and zram are both active — competing swap layers'
          : available ? 'No zswap/zram conflict detected' : 'Swap compression layers unavailable',
        conflict.conflict
          ? ['Disable zswap when using zram as the primary swap layer (guidance only)']
          : [],
      ),
    },
  };
}

export async function inspectZswapState() {
  const params = parseZswapParameters({
    enabled: await readSys('/sys/module/zswap/parameters/enabled'),
    maxPoolPercent: await readSys('/sys/module/zswap/parameters/max_pool_percent'),
    compressor: await readSys('/sys/module/zswap/parameters/compressor'),
    zpool: await readSys('/sys/module/zswap/parameters/zpool'),
  });
  const available = params.enabled != null || params.maxPoolPercent != null;
  const highPool = Number.isFinite(params.maxPoolPercent) && params.maxPoolPercent > 50;
  return {
    available,
    features: {
      62: makeFeature(
        available ? (highPool ? 'warning' : 'ok') : 'unavailable',
        params,
        available
          ? `zswap enabled=${params.enabled}; max_pool_percent=${params.maxPoolPercent ?? 'n/a'}`
          : 'zswap sysfs parameters unavailable',
        highPool ? ['Lower zswap max_pool_percent to avoid retaining too much compressed data in RAM'] : [],
      ),
    },
  };
}

export async function inventorySwapLayers() {
  const swaps = parseProcSwaps(await readSys('/proc/swaps'));
  const meminfo = await readSys('/proc/meminfo');
  const swapTotalKb = Number.parseInt(/SwapTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10);
  const available = swaps.length > 0 || meminfo != null;
  const zramSwap = swaps.filter(s => s.isZram);
  return {
    available,
    features: {
      63: makeFeature(
        available ? 'ok' : 'unavailable',
        { swaps, swapTotalMb: Math.round(swapTotalKb / 1024), zramSwapCount: zramSwap.length },
        available
          ? `${swaps.length} swap entries (${zramSwap.length} zram); total ${Math.round(swapTotalKb / 1024)} MB`
          : 'Could not read /proc/swaps',
        swaps.length === 0 ? ['No swap configured — consider zram on memory-constrained hosts'] : [],
      ),
    },
  };
}

export async function adviseSwappiness() {
  const vmstat = await readSys('/proc/vmstat');
  const current = Number.parseInt(await readSys('/proc/sys/vm/swappiness') ?? '60', 10);
  const zramDevices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const workload = detectWorkloadClass({ zramActive: zramDevices.length > 0 });
  const rec = recommendSwappiness({
    current,
    workload,
    psSwapIn: Number.parseInt(/pswpin\s+(\d+)/.exec(vmstat ?? '')?.[1] ?? '0', 10),
    psSwapOut: Number.parseInt(/pswpout\s+(\d+)/.exec(vmstat ?? '')?.[1] ?? '0', 10),
  });
  const available = Number.isFinite(current);
  return {
    available,
    features: {
      64: makeFeature(
        available ? (rec.shouldChange ? 'warning' : 'ok') : 'unavailable',
        rec,
        available ? `vm.swappiness=${current}; workload=${workload}; recommended=${rec.recommended}` : 'swappiness unavailable',
        rec.shouldChange
          ? [`Consider vm.swappiness=${rec.recommended} for workload "${workload}" (guidance only)`]
          : [],
      ),
    },
  };
}

export async function adviseZramVmTuning() {
  const zramDevices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const swappiness = Number.parseInt(await readSys('/proc/sys/vm/swappiness') ?? '', 10);
  const pageCluster = Number.parseInt(await readSys('/proc/sys/vm/page-cluster') ?? '', 10);
  const tuning = zramVmTuningRecommendation({
    zramActive: zramDevices.length > 0,
    swappiness: Number.isFinite(swappiness) ? swappiness : null,
    pageCluster: Number.isFinite(pageCluster) ? pageCluster : null,
  });
  const available = zramDevices.length > 0;
  const issues = tuning?.issues ?? [];
  return {
    available,
    features: {
      65: makeFeature(
        available ? (issues.length ? 'warning' : 'ok') : 'unavailable',
        {
          optimal: { swappiness: ZRAM_OPTIMAL_SWAPPINESS, pageCluster: ZRAM_OPTIMAL_PAGE_CLUSTER },
          current: { swappiness, pageCluster },
          issues,
        },
        available
          ? issues.length
            ? `${issues.length} zram VM knob(s) differ from optimal (${ZRAM_OPTIMAL_SWAPPINESS}/${ZRAM_OPTIMAL_PAGE_CLUSTER})`
            : 'zram VM knobs match typical Fedora zram profile'
          : 'No zram devices — VM tuning N/A',
        issues.map(i => `Guidance: set vm.${i.key === 'pageCluster' ? 'page-cluster' : i.key}=${i.recommended}`),
      ),
    },
  };
}

export async function inspectOomScoreAdj() {
  const rows = await sampleProcessOomRows({ max: 48 });
  const dashboard = buildOomScoreDashboard(rows.map(r => ({
    pid: r.pid,
    comm: r.comm,
    oomScore: r.oomScore,
    oomScoreAdj: r.oomScoreAdj,
    rssMb: r.rssMb,
  })));
  const available = rows.length > 0;
  const highRisk = dashboard.topKillCandidates.filter(r => r.band === 'critical' || r.band === 'elevated').length;
  return {
    available,
    features: {
      66: makeFeature(
        available ? (highRisk > 3 ? 'warning' : 'ok') : 'unavailable',
        dashboard,
        available
          ? `OOM score dashboard: ${rows.length} processes sampled; ${highRisk} elevated/critical`
          : 'Could not sample /proc/*/oom_score',
        highRisk > 3 ? ['Review top OOM candidates and apply OOMScoreAdjust drop-ins for critical services'] : [],
      ),
    },
  };
}

export async function monitorOomKillTimeline() {
  const journal = await cmd('journalctl', ['-k', '--no-pager', '-n', '250', '--output=cat', '-g', 'oom|Killed process'], 12_000);
  const dmesg = journal ? null : await cmd('dmesg', ['-T'], 8000);
  const timeline = buildOomEventTimeline((journal ?? dmesg ?? '').split('\n'));
  const available = journal != null || dmesg != null;
  return {
    available,
    features: {
      67: makeFeature(
        available ? (timeline.total > 0 ? 'warning' : 'ok') : 'unavailable',
        timeline,
        available
          ? timeline.total
            ? `${timeline.total} OOM kill event(s) in kernel log sample`
            : 'No OOM kills in recent kernel log sample'
          : 'Kernel log unavailable for OOM timeline',
        timeline.total > 0 ? ['Investigate memory pressure root cause; protect audio/compositor with OOMScoreAdjust'] : [],
      ),
    },
  };
}

export async function adviseOomProtection() {
  const wizard = suggestOomProtectionDropin('pipewire', 'hard');
  const rows = await sampleProcessOomRows({ max: 24 });
  const unprotected = rows.filter(r => (r.oomScoreAdj ?? 0) >= 0 && (r.oomScore ?? 0) > 600).slice(0, 8);
  const available = true;
  return {
    available,
    features: {
      68: makeFeature(
        unprotected.length ? 'info' : 'ok',
        { wizard, unprotectedHighScore: unprotected },
        'OOM protection drop-in guidance for critical desktop services (no automatic writes)',
        unprotected.length
          ? ['Use systemctl edit <service> to add OOMScoreAdjust=-500 for latency-critical daemons']
          : [],
      ),
    },
  };
}

export async function collectMemoryCompressionIntelligence() {
  const parts = await Promise.all([
    inspectZramDevices(),
    analyzeZramCompression(),
    detectZswapZramConflictFeature(),
    inspectZswapState(),
    inventorySwapLayers(),
    adviseSwappiness(),
    adviseZramVmTuning(),
    inspectOomScoreAdj(),
    monitorOomKillTimeline(),
    adviseOomProtection(),
  ]);
  const features = {};
  let available = false;
  for (const part of parts) {
    if (part.available) available = true;
    Object.assign(features, part.features);
  }
  return { available, features };
}