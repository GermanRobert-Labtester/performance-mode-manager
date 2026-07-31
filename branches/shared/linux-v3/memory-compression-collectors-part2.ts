// Memory compression collectors (part 2) — swappiness, zram VM, OOM.
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseZramctlOutput,
  zramVmTuningRecommendation,
  ZRAM_OPTIMAL_SWAPPINESS,
  ZRAM_OPTIMAL_PAGE_CLUSTER,
} from '../monitoring/memory-intelligence.js';
import {
  buildOomScoreDashboard,
  buildOomEventTimeline,
  suggestOomProtectionDropin,
  recommendSwappiness,
  detectWorkloadClass,
} from '../monitoring/memory-management-intelligence.js';
import { sampleProcessOomRows } from './memory-compression-collectors.js';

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
