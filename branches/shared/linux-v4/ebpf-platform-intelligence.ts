// Advanced eBPF platform features — features 91–100.

import fs from 'fs/promises';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

interface BpfProgram {
  readonly id: number;
  readonly type: string;
  readonly name: string | null;
  xlated: number | null;
  jited: number | null;
  hasBtf: boolean;
}

export function parseBpftoolProg(text = '') {
  const progs: BpfProgram[] = [];
  let cur: BpfProgram | null = null;
  for (const line of String(text).split('\n')) {
    const id = /^(\d+):\s+(\S+)\s+name\s+(\S+)/.exec(line.trim())
      ?? /^(\d+):\s+(\S+)/.exec(line.trim());
    if (id) {
      cur = {
        id: Number.parseInt(id[1], 10),
        type: id[2],
        name: id[3] ?? null,
        xlated: null,
        jited: null,
        hasBtf: false,
      };
      progs.push(cur);
      continue;
    }
    if (!cur) continue;
    const xl = /xlated\s+(\d+)B/i.exec(line)?.[1];
    if (xl) cur.xlated = Number.parseInt(xl, 10);
    const jt = /jited\s+(\d+)B/i.exec(line)?.[1];
    if (jt) cur.jited = Number.parseInt(jt, 10);
    if (/btf_id|btf/i.test(line)) cur.hasBtf = true;
  }
  return progs;
}

export function parseBpftoolMap(text = '') {
  const maps: Array<{
    readonly id: number;
    readonly type: string;
    readonly name: string | null;
    readonly isRingbuf: boolean;
    readonly isPerf: boolean;
  }> = [];
  for (const line of String(text).split('\n')) {
    const m = /^(\d+):\s+(\S+)\s+name\s+(\S+)/.exec(line.trim())
      ?? /^(\d+):\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    maps.push({
      id: Number.parseInt(m[1], 10),
      type: m[2],
      name: m[3] ?? null,
      isRingbuf: /ringbuf/i.test(m[2]),
      isPerf: /perf_event_array/i.test(m[2]),
    });
  }
  return maps;
}

export function assessCorePortability(progs: readonly BpfProgram[] = [], hasVmlinuxBtf = false) {
  const withoutBtf = progs.filter(p => !p.hasBtf);
  return {
    hasVmlinuxBtf,
    progCount: progs.length,
    withoutBtf: withoutBtf.length,
    portableHint: hasVmlinuxBtf
      ? 'Kernel BTF present — CO-RE programs can relocate'
      : 'No vmlinux BTF — CO-RE limited; rebuild against this kernel',
    level: hasVmlinuxBtf ? 'ok' : 'warning',
  };
}

export function verifierBudget(progs: readonly BpfProgram[] = [], limit = 1_000_000) {
  // Use xlated bytes as rough complexity proxy when insn count unavailable
  const ranked = progs
    .map(p => ({ ...p, proxy: p.xlated ?? 0 }))
    .sort((a, b) => b.proxy - a.proxy);
  return {
    limit,
    top: ranked.slice(0, 10),
    nearLimit: ranked.filter(p => p.proxy > limit * 0.05), // bytes heuristic only
    note: 'Instruction limit historically 1M; prefer bpftool prog show for insn counts',
  };
}

export async function collectEbpfPlatformIntelligence() {
  try {
    let hasBtf = false;
    try {
      await fs.access('/sys/kernel/btf/vmlinux');
      hasBtf = true;
    } catch {
      hasBtf = false;
    }

    const progText = await cmd('bpftool', ['prog', 'show'], 8_000);
    const mapText = await cmd('bpftool', ['map', 'show'], 8_000);
    const progs = parseBpftoolProg(progText ?? '');
    const maps = parseBpftoolMap(mapText ?? '');
    const core = assessCorePortability(progs, hasBtf);
    const budget = verifierBudget(progs);
    const ring = maps.filter(m => m.isRingbuf || m.isPerf);

    const cilium = await cmd('cilium', ['status'], 6_000)
      ?? await cmd('cilium', ['endpoint', 'list'], 6_000);

    const ssBpf = await cmd('ss', ['-tulpn'], 5_000);
    // classic BPF detection is best-effort via ss --bpf if available
    const ssBpfDetail = await cmd('ss', ['--bpf', '-a'], 5_000);

    const features = {
      91: makeFeature(
        core.level === 'warning' ? 'warning' : 'ok',
        core,
        core.portableHint,
        hasBtf ? [] : ['Install kernel-debuginfo / enable CONFIG_DEBUG_INFO_BTF'],
      ),
      92: makeFeature(
        hasBtf ? 'ok' : 'info',
        {
          path: '/sys/kernel/btf/vmlinux',
          present: hasBtf,
          dump: 'bpftool btf dump file /sys/kernel/btf/vmlinux format c | head',
        },
        hasBtf ? 'BTF browser: vmlinux BTF available' : 'vmlinux BTF missing',
        [],
      ),
      93: makeFeature(
        ring.length ? 'ok' : 'info',
        { ringOrPerfMaps: ring, totalMaps: maps.length },
        ring.length
          ? `${ring.length} ringbuf/perf event array map(s)`
          : maps.length
            ? `${maps.length} BPF maps; none typed ringbuf in parse`
            : 'bpftool map show unavailable or empty',
        ring.length ? ['Watch consumer lag; overflow drops events silently'] : [],
      ),
      94: makeFeature(
        cilium ? 'ok' : 'info',
        { cilium: cilium?.slice(0, 800) ?? null },
        cilium ? 'Cilium/eBPF mesh status available' : 'Cilium CLI not present',
        [],
      ),
      95: makeFeature(
        progs.length ? 'ok' : 'info',
        budget,
        progs.length
          ? `Verifier budget proxy for ${progs.length} program(s)`
          : 'No BPF programs listed',
        [],
      ),
      96: guidanceFeature(
        'info',
        {
          type: 'BPF_PROG_TYPE_ITER',
          demos: ['eBPF ps (task iter)', 'eBPF ss (socket iter)'],
          tool: 'bpftool iter pin',
        },
        'eBPF iterators demo panel (guidance)',
        ['Use bpftool-iter programs for task/socket enumeration without /proc walk'],
      ),
      97: guidanceFeature(
        'info',
        {
          sources: ['cilium policy get', 'bpfilter', 'cgroup/skb programs'],
          render: 'identity × identity allow/deny matrix',
        },
        'Network policy enforcement map for eBPF CNI policies (guidance)',
        cilium ? ['cilium policy get; cilium monitor -t drop'] : ['Install Cilium or inspect tc/cgroup BPF filters'],
      ),
      98: guidanceFeature(
        'info',
        {
          method: 'diff BTF struct layouts across kernel versions',
          risk: 'non-CO-RE programs break when field offsets change',
        },
        'Kernel struct layout change detector (BTF diff guidance)',
        ['Rebuild with CO-RE or recompile against target kernel headers'],
      ),
      99: makeFeature(
        'info',
        {
          metric: 'time(bpf BPF_PROG_LOAD → verifier accept)',
          progs: progs.slice(0, 5).map(p => ({ id: p.id, name: p.name, xlated: p.xlated })),
        },
        'eBPF prog load-time profiler: use bpftool/load instrumentation for stage timings',
        [],
      ),
      100: makeFeature(
        'info',
        {
          classic: 'SO_ATTACH_FILTER (cBPF)',
          modern: 'SO_ATTACH_BPF / SO_ATTACH_REUSEPORT_EBPF',
          ssSample: Boolean(ssBpf),
          ssBpf: Boolean(ssBpfDetail),
        },
        'cBPF→eBPF migration advisor: prefer eBPF socket filters for maintainability',
        ['Audit setsockopt SO_ATTACH_FILTER users; migrate to eBPF'],
      ),
    };

    return {
      available: hasBtf || progs.length > 0 || maps.length > 0 || Boolean(cilium),
      features,
    };
  } catch {
    return emptyCollector();
  }
}
