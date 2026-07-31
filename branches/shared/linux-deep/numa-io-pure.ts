// NUMA / I/O intelligence — features 72–96, 97–107.
// Pure + shared decls (async collectors live in numa-io-intelligence.ts).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids, parseKeyValueColon, type FeatureMap,
} from './helpers.js';

export interface NumaNode {
  readonly node: number;
  cpus: number[];
  memoryMb: number | null;
}
export interface NumaStatRow {
  readonly node: number;
  readonly numaHit: number;
  readonly numaMiss: number;
}
export interface BlockSchedulerRow {
  readonly name: string;
  readonly scheduler: string | null;
  readonly readahead: number;
}
export interface IoUringRow {
  readonly uringFdCount: number;
}

export function parseNumactlHardware(text: unknown) {
  const nodes: NumaNode[] = [];
  let current: NumaNode | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const node = /node (\d+) cpus:/.exec(line);
    if (node) {
      if (current) nodes.push(current);
      current = { node: Number.parseInt(node[1], 10), cpus: [], memoryMb: null };
      const cpus = line.split('cpus:')[1]?.trim().split(/\s+/).map(Number.parseInt).filter(Number.isFinite);
      if (cpus) current.cpus = cpus;
    }
    const mem = /node (\d+) size:\s*(\d+)\s*MB/.exec(line);
    if (mem && current) current.memoryMb = Number.parseInt(mem[2], 10);
  }
  if (current) nodes.push(current);
  return nodes;
}

export function parseNumastat(text: unknown) {
  const rows: NumaStatRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^node(\d+)\s+(\d+)\s+(\d+)/.exec(line.trim());
    if (m) rows.push({ node: Number.parseInt(m[1], 10), numaHit: Number.parseInt(m[2], 10), numaMiss: Number.parseInt(m[3], 10) });
  }
  return rows;
}

export function scoreNumaImbalance(rows: readonly NumaStatRow[] = []) {
  if (!rows.length) return { score: null, level: 'unknown' };
  const missRates = rows.map(r => {
    const total = r.numaHit + r.numaMiss;
    return total > 0 ? r.numaMiss / total : 0;
  });
  const avgMiss = missRates.reduce((a, b) => a + b, 0) / missRates.length;
  return { score: Math.round((1 - avgMiss) * 100), avgMiss, level: avgMiss > 0.15 ? 'warning' : 'ok' };
}

export function parseL3Domains(text: unknown) {
  const domains: Array<{ readonly index: number; readonly cpus: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /L3 index (\d+).*CPUs?:\s*([0-9,\s-]+)/i.exec(line);
    if (m) domains.push({ index: Number.parseInt(m[1], 10), cpus: m[2].trim() });
  }
  return domains;
}

export function parseBlockSchedulers(sysfsEntries: readonly BlockSchedulerRow[] = []) {
  return sysfsEntries.map(({ name, scheduler, readahead }) => ({
    device: name,
    scheduler,
    readaheadKb: readahead,
  }));
}

export function scanIoUringUsage<T extends IoUringRow>(rows: readonly T[] = []): T[] {
  return rows.filter(r => r.uringFdCount > 0);
}

