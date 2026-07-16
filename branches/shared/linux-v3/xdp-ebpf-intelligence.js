// XDP / eBPF network intelligence — features 107–116.

import {
  cmd, readSys, makeFeature,
} from './helpers.js';

export function parseBpftoolProgList(text) {
  const progs = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) progs.push({ id: match[1], type: match[2], name: match[4] });
  }
  return progs;
}

export function parseBpftoolMapList(text) {
  const maps = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) maps.push({ id: match[1], type: match[2], name: match[4] });
  }
  return maps;
}

export function parseIpLinkXdp(text) {
  const interfaces = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const iface = /^\d+:\s*(\S+):/.exec(line.trim());
    if (iface) {
      if (current) interfaces.push(current);
      current = { name: iface[1], xdp: null, xdpOffload: null, flags: [] };
    } else if (current) {
      const xdp = /xdp\/(\S+)/i.exec(line);
      if (xdp) current.xdp = xdp[1];
      const offload = /xdpoffload/i.test(line);
      if (offload) current.xdpOffload = true;
      if (/<([^>]+)>/.test(line)) {
        const flags = line.match(/<([^>]+)>/g) ?? [];
        current.flags.push(...flags.map(f => f.replace(/[<>]/g, '')));
      }
    }
  }
  if (current) interfaces.push(current);
  return interfaces;
}

export function parseTcBpfFilters(text) {
  const filters = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/bpf|cls_bpf|xdp/i.test(line)) continue;
    const iface = /dev\s+(\S+)/.exec(line)?.[1] ?? null;
    const handle = /handle\s+(\S+)/.exec(line)?.[1] ?? null;
    const prog = /id\s+(\d+)|prog\s+(\d+)/i.exec(line);
    filters.push({
      iface,
      handle,
      progId: prog?.[1] ?? prog?.[2] ?? null,
      line: line.trim().slice(0, 160),
    });
  }
  return filters;
}

export function parseTcQdiscSummary(text) {
  const qdiscs = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /qdisc\s+(\S+)\s+(\S+)\s+dev\s+(\S+)/.exec(line);
    if (match) qdiscs.push({ kind: match[1], handle: match[2], iface: match[3] });
  }
  return qdiscs;
}

export function summarizeXdpAttachment(interfaces = []) {
  const attached = interfaces.filter(i => i.xdp);
  const offload = attached.filter(i => i.xdpOffload);
  return {
    total: interfaces.length,
    attached: attached.length,
    offload: offload.length,
    multiMode: attached.some(i => /multi/i.test(i.xdp ?? '')),
  };
}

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

export async function collectXdpEbpfIntelligence() {
  const parts = await Promise.all([
    bpfInventory(),
    xdpAttachment(),
    tcBpfChain(),
    bpfRuntimePosture(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}