// XDP / eBPF network intelligence — features 107–116.
// Pure + shared decls (async collectors live in xdp-ebpf-intelligence.ts).

import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export interface BpfInventoryRow { readonly id: string; readonly type: string; readonly name: string }
export interface XdpInterface { readonly name: string; xdp: string | null; xdpOffload: boolean; readonly flags: string[] }

export function parseBpftoolProgList(text: unknown): BpfInventoryRow[] {
  const progs: BpfInventoryRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) progs.push({ id: match[1] ?? '', type: match[2] ?? '', name: match[4] ?? '' });
  }
  return progs;
}

export function parseBpftoolMapList(text: unknown): BpfInventoryRow[] {
  const maps: BpfInventoryRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) maps.push({ id: match[1] ?? '', type: match[2] ?? '', name: match[4] ?? '' });
  }
  return maps;
}

export function parseIpLinkXdp(text: unknown): XdpInterface[] {
  const interfaces: XdpInterface[] = [];
  let current: XdpInterface | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const iface = /^\d+:\s*(\S+):/.exec(line.trim());
    if (iface) {
      if (current) interfaces.push(current);
      current = { name: iface[1] ?? 'unknown', xdp: null, xdpOffload: false, flags: [] };
    } else if (current) {
      const xdp = /xdp\/(\S+)/i.exec(line);
      if (xdp?.[1]) current.xdp = xdp[1];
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

export function parseTcBpfFilters(text: unknown) {
  const filters: Array<{ iface: string | null; handle: string | null; progId: string | null; line: string }> = [];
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

export function parseTcQdiscSummary(text: unknown) {
  const qdiscs: Array<{ kind: string; handle: string; iface: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /qdisc\s+(\S+)\s+(\S+)\s+dev\s+(\S+)/.exec(line);
    if (match) qdiscs.push({ kind: match[1] ?? '', handle: match[2] ?? '', iface: match[3] ?? '' });
  }
  return qdiscs;
}

export function summarizeXdpAttachment(interfaces: readonly XdpInterface[] = []) {
  const attached = interfaces.filter(i => i.xdp);
  const offload = attached.filter(i => i.xdpOffload);
  return {
    total: interfaces.length,
    attached: attached.length,
    offload: offload.length,
    multiMode: attached.some(i => /multi/i.test(i.xdp ?? '')),
  };
}

