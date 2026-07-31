// Network / package intelligence — features 108–125.
// Pure + shared decls (async collectors live in network-package-intelligence.ts).

import {
  cmd, readSys, makeFeature, type FeatureMap,
} from './helpers.js';
import { parseProcNetTcp, TCP_STATE_LABELS } from '../codex/network-diagnostics-intelligence.js';

export interface TcpSocketLike {
  readonly state?: string;
  readonly stateLabel?: string;
}

export interface PackageRow {
  readonly name: string;
  readonly version: string;
}

export function parseNicErrors(text: unknown) {
  const rows: Array<{ readonly counter: string; readonly value: number }> = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/rx_|tx_/.test(line)) continue;
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    rows.push({ counter: cols[0], value: Number.parseInt(cols[1], 10) });
  }
  return rows;
}

export function aggregateTcpStates(sockets: readonly TcpSocketLike[] = []) {
  const states: Record<string, number> = {};
  for (const s of sockets) {
    const state = s.state ?? 'unknown';
    const label = s.stateLabel ?? TCP_STATE_LABELS[state as keyof typeof TCP_STATE_LABELS] ?? state;
    states[label] = (states[label] ?? 0) + 1;
  }
  return states;
}

export function parseConntrackCount(text: unknown) {
  const source = String(text ?? '');
  const count = /count=(\d+)/.exec(source)?.[1]
    ?? /nf_conntrack_count\s+(\d+)/.exec(source)?.[1];
  const max = /max=(\d+)/.exec(source)?.[1]
    ?? /nf_conntrack_max\s+(\d+)/.exec(source)?.[1];
  return {
    count: Number.parseInt(count ?? '', 10),
    max: Number.parseInt(max ?? '', 10),
  };
}

export function parseSnmpRetransmit(text: unknown): { outSegs?: number; retrans?: number } {
  const out: { outSegs?: number; retrans?: number } = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /Tcp:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/.exec(line);
    if (m) {
      out.outSegs = Number.parseInt(m[11], 10);
      out.retrans = Number.parseInt(m[12] ?? m[11], 10);
    }
    const r = /TcpRetransSegs\s+(\d+)/i.exec(line);
    if (r) out.retrans = Number.parseInt(r[1], 10);
  }
  return out;
}

export function parsePackageList(text: unknown, manager = 'rpm'): PackageRow[] {
  const pkgs: PackageRow[] = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    if (manager === 'rpm') {
      const cols = line.split(/\s+/);
      if (cols.length >= 2) pkgs.push({ name: cols[0], version: cols[1] });
    } else {
      const m = /^(\S+)\s+(\S+)/.exec(line);
      if (m) pkgs.push({ name: m[1], version: m[2] });
    }
  }
  return pkgs;
}

export function detectOrphanedPackages(
  installed: readonly PackageRow[] = [],
  provides: ReadonlySet<string> = new Set(),
) {
  return installed.filter(p => !provides.has(p.name)).slice(0, 30);
}

export function parseSnapList(text: unknown) {
  const snaps: Array<{ readonly name: string; readonly version: string; readonly rev: string; readonly tracking: string }> = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    snaps.push({ name: cols[0], version: cols[1], rev: cols[2], tracking: cols[3] });
  }
  return snaps;
}

