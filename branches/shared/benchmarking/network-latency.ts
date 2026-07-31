// Network latency benchmark — gateway, DNS, LAN, and configurable remote targets.

import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import type { BenchmarkExec } from './app-launch-bench.js';

export interface PingStats {
  readonly minMs?: number;
  readonly avgMs: number | null;
  readonly maxMs?: number;
  readonly jitterMs?: number;
  readonly transmitted?: number | null;
  readonly received?: number | null;
  readonly lossPct?: number | null;
}

export interface PingResult extends PingStats {
  readonly host: string | null;
  readonly available: boolean;
  readonly score?: number | null;
  readonly reason?: string;
  readonly error?: string;
}

export type ReadTextFile = (filePath: string) => Promise<string>;

export function parsePingStats(text: unknown): PingStats {
  const str = String(text ?? '');
  const minAvgMax = /rtt min\/avg\/max\/mdev = ([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/.exec(str);
  if (minAvgMax) {
    return {
      minMs: Number.parseFloat(minAvgMax[1]),
      avgMs: Number.parseFloat(minAvgMax[2]),
      maxMs: Number.parseFloat(minAvgMax[3]),
      jitterMs: Number.parseFloat(minAvgMax[4]),
    };
  }
  const avgOnly = /round-trip min\/avg\/max\/stddev = ([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/.exec(str);
  if (avgOnly) {
    return {
      minMs: Number.parseFloat(avgOnly[1]),
      avgMs: Number.parseFloat(avgOnly[2]),
      maxMs: Number.parseFloat(avgOnly[3]),
      jitterMs: Number.parseFloat(avgOnly[4]),
    };
  }
  const transmitted = /(\d+) packets transmitted, (\d+) received/.exec(str);
  const loss = /(\d+(?:\.\d+)?)% packet loss/.exec(str);
  return {
    transmitted: transmitted ? Number.parseInt(transmitted[1], 10) : null,
    received: transmitted ? Number.parseInt(transmitted[2], 10) : null,
    lossPct: loss ? Number.parseFloat(loss[1]) : null,
    avgMs: null,
  };
}

export function parseDefaultGateway(routeText: unknown): string | null {
  const lines = String(routeText ?? '').trim().split('\n').slice(1);
  let best: { gateway: string; metric: number } | null = null;
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3 || cols[1] !== '00000000') continue;
    const metric = Number.parseInt(cols[6] ?? '0', 10);
    const gwHex = cols[2];
    if (!gwHex || gwHex === '00000000') continue;
    const octets = gwHex.match(/(..)(..)(..)(..)/);
    if (!octets) continue;
    const ip = [4, 3, 2, 1].map(i => Number.parseInt(octets[i], 16)).join('.');
    if (!best || metric < best.metric) best = { gateway: ip, metric };
  }
  return best?.gateway ?? null;
}

export async function detectDefaultGateway({ readFile = (filePath: string) => fs.readFile(filePath, 'utf8') }: { readonly readFile?: ReadTextFile } = {}) {
  try {
    const route = await readFile('/proc/net/route');
    return parseDefaultGateway(route);
  } catch {
    return null;
  }
}

/** Pick a non-loopback host/local address from /proc/net/fib_trie. */
export function parseLanHostFromFibTrie(text: string): string | null {
  // Real kernel format places the IP on the line before `/32 host LOCAL`
  // (lowercase). The previous `/32 HOST` regex never matched; the fallback
  // `|-- (ip)` often returned 0.0.0.0.
  const lines = text.split('\n');
  let lastIp: string | null = null;
  for (const line of lines) {
    const ipLine = /^\s*\|--\s+([\d.]+)\s*$/.exec(line);
    if (ipLine) {
      lastIp = ipLine[1] ?? null;
      continue;
    }
    if (!/\/32\s+host\b/i.test(line) || !lastIp) continue;
    if (lastIp === '0.0.0.0' || lastIp.startsWith('127.')) {
      lastIp = null;
      continue;
    }
    return lastIp;
  }
  return null;
}

export async function detectLanHost({ readFile = (filePath: string) => fs.readFile(filePath, 'utf8') }: { readonly readFile?: ReadTextFile } = {}) {
  try {
    const text = await readFile('/proc/net/fib_trie');
    return parseLanHostFromFibTrie(text) ?? '127.0.0.1';
  } catch {
    return '127.0.0.1';
  }
}

async function pingHost(host: string | null, { execFn = execFileAsync, count = 4, timeoutMs = 12_000 }: {
  readonly execFn?: BenchmarkExec;
  readonly count?: number;
  readonly timeoutMs?: number;
} = {}): Promise<PingResult> {
  if (!host) return { host, available: false, reason: 'no_host', avgMs: null };
  try {
    const { stdout } = await execFn('ping', ['-c', String(count), '-W', '2', host], { timeout: timeoutMs });
    const stats = parsePingStats(stdout);
    return {
      host,
      available: stats.avgMs != null,
      ...stats,
      score: stats.avgMs != null ? 1000 / stats.avgMs : null,
    };
  } catch (error: unknown) {
    return { host, available: false, error: error instanceof Error ? error.message : String(error), avgMs: null };
  }
}

export async function runNetworkLatencyBench({
  execFn = execFileAsync,
  remoteHosts = ['1.1.1.1', '8.8.8.8'],
  dnsHost = '1.1.1.1',
  readFile = (filePath: string) => fs.readFile(filePath, 'utf8'),
}: {
  readonly execFn?: BenchmarkExec;
  readonly remoteHosts?: readonly string[];
  readonly dnsHost?: string;
  readonly readFile?: ReadTextFile;
} = {}) {
  const [gateway, lanHost] = await Promise.all([
    detectDefaultGateway({ readFile }),
    detectLanHost({ readFile }),
  ]);
  const targets = {
    gateway: await pingHost(gateway, { execFn }),
    dns: await pingHost(dnsHost, { execFn }),
    lan: await pingHost(lanHost, { execFn }),
  };
  const remotes: PingResult[] = [];
  for (const host of remoteHosts.slice(0, 4)) {
    remotes.push(await pingHost(host, { execFn }));
  }
  const avgs = [
    targets.gateway?.avgMs,
    targets.dns?.avgMs,
    targets.lan?.avgMs,
    ...remotes.map(r => r.avgMs),
  ].filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const meanLatency = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
  return {
    available: avgs.length > 0,
    gateway: targets.gateway,
    dns: targets.dns,
    lan: targets.lan,
    remotes,
    meanLatencyMs: meanLatency,
    score: meanLatency != null ? 1000 / meanLatency : null,
    workload: 'network-latency',
  };
}
