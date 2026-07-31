// XDP / eBPF network intelligence — features 107–116.
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseBpftoolProgList,
  parseBpftoolMapList,
  parseIpLinkXdp,
  parseTcBpfFilters,
  parseTcQdiscSummary,
  summarizeXdpAttachment,
} from './xdp-ebpf-pure.js';
export * from './xdp-ebpf-pure.js';

async function bpfInventory() {
  const progs = parseBpftoolProgList(await cmd('bpftool', ['prog', 'list']) ?? '');
  const maps = parseBpftoolMapList(await cmd('bpftool', ['map', 'list']) ?? '');
  const available = progs.length > 0 || maps.length > 0;
  return {
    available,
    features: {
      107: makeFeature(
        progs.length ? 'ok' : 'info',
        { count: progs.length, progs: progs.slice(0, 20) },
        `${progs.length} BPF programs loaded`,
        progs.length ? [] : ['No BPF programs — XDP/TC offload may be unused'],
      ),
      108: makeFeature(
        maps.length ? 'ok' : 'info',
        { count: maps.length, maps: maps.slice(0, 20) },
        `${maps.length} BPF maps active`,
        [],
      ),
    },
  };
}
async function xdpAttachment() {
  const ipLink = await cmd('ip', ['-d', 'link', 'show']);
  const bpfNet = await cmd('bpftool', ['net']);
  const interfaces = parseIpLinkXdp(ipLink ?? '');
  const summary = summarizeXdpAttachment(interfaces);
  const available = ipLink != null;
  return {
    available,
    features: {
      109: makeFeature(
        summary.attached ? 'ok' : 'info',
        { summary, interfaces: interfaces.filter(i => i.xdp).slice(0, 12) },
        `${summary.attached}/${summary.total} interfaces have XDP programs`,
        summary.attached ? [] : ['Attach XDP programs via bpftool or ip link for early packet filtering'],
      ),
      111: makeFeature(
        'info',
        {
          offloadCount: summary.offload,
          bpfNet: bpfNet?.trim().slice(0, 400) ?? null,
        },
        summary.offload
          ? `${summary.offload} interface(s) use XDP hardware offload`
          : 'No XDP offload detected — software XDP or none',
        summary.offload ? [] : ['NIC offload requires driver support and bpftool net attach'],
      ),
      115: makeFeature(
        summary.multiMode ? 'info' : 'ok',
        { multiMode: summary.multiMode },
        summary.multiMode ? 'XDP multi-program mode detected' : 'Single-program XDP mode or none',
        [],
      ),
    },
  };
}
async function tcBpfChain() {
  const tcFilter = await cmd('tc', ['filter', 'show']);
  const tcQdisc = await cmd('tc', ['qdisc', 'show']);
  const filters = parseTcBpfFilters(tcFilter ?? '');
  const qdiscs = parseTcQdiscSummary(tcQdisc ?? '');
  const available = tcFilter != null || tcQdisc != null;
  return {
    available,
    features: {
      110: makeFeature(
        filters.length ? 'ok' : 'info',
        { count: filters.length, filters: filters.slice(0, 16) },
        `${filters.length} TC BPF classifier/filter entries`,
        filters.length ? [] : ['No tc BPF filters — consider cls_bpf for programmable QoS'],
      ),
      114: makeFeature(
        qdiscs.length ? 'ok' : 'info',
        { qdiscs: qdiscs.slice(0, 16), bpfFilters: filters.length },
        `${qdiscs.length} qdiscs; ${filters.length} BPF filters in chain`,
        [],
      ),
    },
  };
}
async function bpfRuntimePosture() {
  const jit = await readSys('/proc/sys/net/core/bpf_jit_enable');
  const unpriv = await readSys('/proc/sys/kernel/unprivileged_bpf_disabled');
  const lockdown = await readSys('/sys/kernel/security/lockdown');
  const ringHint = await readSys('/proc/sys/kernel/bpf_stats_enabled');
  const available = jit != null || unpriv != null;
  return {
    available,
    features: {
      112: makeFeature(
        jit === '1' || jit === '2' ? 'ok' : 'warning',
        { bpf_jit_enable: jit },
        `BPF JIT ${jit === '1' || jit === '2' ? 'enabled' : 'disabled or restricted'}`,
        jit === '0' ? ['Enable net.core.bpf_jit_enable=1 for lower XDP/TC program overhead'] : [],
      ),
      113: makeFeature(
        unpriv === '1' || /integrity|confidentiality/i.test(lockdown ?? '') ? 'ok' : 'warning',
        { unprivileged_bpf_disabled: unpriv, lockdown: lockdown?.trim().slice(0, 80) },
        unpriv === '1' ? 'Unprivileged BPF disabled' : 'Unprivileged BPF may be allowed',
        unpriv !== '1' ? ['Set kernel.unprivileged_bpf_disabled=1 on production hosts'] : [],
      ),
      116: makeFeature(
        'info',
        { bpf_stats_enabled: ringHint, hint: 'bpftool prog tracelog / perf buffer for live telemetry' },
        'BPF ring buffer / perf event tracing availability',
        ['Use bpftool prog tracelog for debugging XDP drop reasons'],
      ),
    },
  };
}
export async function collectXdpEbpfIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    bpfInventory,
    xdpAttachment,
    tcBpfChain,
    bpfRuntimePosture,
  );
}

