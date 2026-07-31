// Network bond health, TCP socket states, DNS latency benchmarking.

import fs from 'fs';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';

interface BondSlave {
  name: string;
  up: boolean;
  linkFailures: number;
}

export interface BondStatus {
  mode: string | null;
  slaves: BondSlave[];
}

export interface TcpSocket {
  readonly local: string;
  readonly remote: string;
  readonly state: string;
  readonly stateLabel: string;
  readonly inode: string | undefined;
  readonly pid?: number | null;
  readonly comm?: string | null;
}

type CommandRunner = (binary: string, args: readonly string[]) => Promise<string | null>;

function readSysFile(filePath: string, maxBytes = 65536): string | null {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return fs.readFileSync(safe, 'utf8').slice(0, maxBytes);
  } catch {
    return null;
  }
}

export const TCP_STATE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  '01': 'ESTABLISHED',
  '02': 'SYN_SENT',
  '03': 'SYN_RECV',
  '04': 'FIN_WAIT1',
  '05': 'FIN_WAIT2',
  '06': 'TIME_WAIT',
  '07': 'CLOSE',
  '08': 'CLOSE_WAIT',
  '09': 'LAST_ACK',
  '0A': 'LISTEN',
  '0B': 'CLOSING',
});

export const CLOSE_WAIT_WARN = 20;
export const TIME_WAIT_WARN = 500;

export function parseBondingMii(text: unknown): BondStatus[] {
  const bonds: BondStatus[] = [];
  let current: BondStatus | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const bondStart = /^Bonding Mode:/.test(line);
    if (bondStart && current) bonds.push(current);
    if (bondStart) current = { slaves: [], mode: line.split(':')[1]?.trim() ?? null };
    const slave = /Slave Interface:\s*(\S+)/.exec(line);
    if (slave && current) {
      current.slaves.push({ name: slave[1], up: true, linkFailures: 0 });
    }
    const mii = /MII Status:\s*(\S+)/i.exec(line);
    if (mii && current?.slaves?.length) {
      current.slaves[current.slaves.length - 1].up = mii[1].toLowerCase() === 'up';
    }
    const fail = /Link Failure Count:\s*(\d+)/.exec(line);
    if (fail && current?.slaves?.length) {
      current.slaves[current.slaves.length - 1].linkFailures = Number.parseInt(fail[1], 10);
    }
  }
  if (current) bonds.push(current);
  return bonds;
}

export function classifyBondHealth(
  bond: { readonly slaves: readonly Pick<BondSlave, 'up'>[] },
) {
  const slaves = bond.slaves ?? [];
  const up = slaves.filter(s => s.up).length;
  if (up === 0) return { level: 'critical', label: 'failed' };
  if (up < slaves.length) return { level: 'warning', label: 'degraded' };
  return { level: 'ok', label: 'healthy' };
}

export function parseProcNetTcp(text: unknown): TcpSocket[] {
  const sockets: TcpSocket[] = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const state = cols[3]?.toUpperCase();
    sockets.push({ local: cols[1], remote: cols[2], state, stateLabel: TCP_STATE_LABELS[state] ?? state, inode: cols[9] });
  }
  return sockets;
}

export function aggregateSocketStates(sockets: readonly TcpSocket[] = []) {
  const byProcess = new Map<number | string, {
    pid: number | string;
    comm: string | number;
    states: Record<string, number>;
  }>();
  for (const sock of sockets) {
    const key = sock.pid ?? 'unknown';
    const row = byProcess.get(key) ?? { pid: key, comm: sock.comm ?? key, states: {} };
    const label = sock.stateLabel ?? sock.state;
    row.states[label] = (row.states[label] ?? 0) + 1;
    byProcess.set(key, row);
  }
  return [...byProcess.values()].sort((a, b) => {
    const aClose = a.states.CLOSE_WAIT ?? 0;
    const bClose = b.states.CLOSE_WAIT ?? 0;
    return bClose - aClose;
  });
}

export function classifySocketPressure(states: Readonly<Record<string, number>> = {}) {
  const hints: string[] = [];
  let level = 'ok';
  const closeWait = states.CLOSE_WAIT ?? 0;
  const timeWait = states.TIME_WAIT ?? 0;
  if (closeWait >= CLOSE_WAIT_WARN) {
    level = 'warning';
    hints.push('High CLOSE_WAIT — remote closed but local app has not called close()');
  }
  if (timeWait >= TIME_WAIT_WARN) {
    hints.push('High TIME_WAIT — may exhaust ephemeral ports under high connection rates');
  }
  return { level, hints, closeWait, timeWait };
}

export {
  buildDnsLatencyHistogram,
  diagnoseDnsLatency,
  benchmarkResolvectl,
  compareDnsLatency,
} from './network-dns-intelligence.js';

export function readBondSlaves(): Array<{ bond: string; slaves: string[]; mode?: string }> {
  const bonds: Array<{ bond: string; slaves: string[]; mode?: string }> = [];
  const net = '/sys/class/net';
  if (!fs.existsSync(net)) return bonds;
  for (const iface of fs.readdirSync(net)) {
    const bonding = path.join(net, iface, 'bonding', 'slaves');
    if (!fs.existsSync(bonding)) continue;
    const slaves = readSysFile(bonding, 256)?.trim().split(/\s+/).filter(Boolean) || [];
    const mode = readSysFile(path.join(net, iface, 'bonding', 'mode'), 64)?.trim();
    bonds.push({ bond: iface, slaves, mode });
  }
  return bonds;
}

export async function getBondFailoverTimeline({ journalLines = 200, cmd = null }: {
  readonly journalLines?: number;
  readonly cmd?: CommandRunner | null;
} = {}) {
  const bonds = readBondSlaves();
  const events: Array<{ timestamp: string | null; line: string }> = [];
  if (!cmd) return { bonds, events };
  try {
    const stdout = await cmd('journalctl', ['-u', 'NetworkManager', '--no-pager', '-n', String(journalLines)]);
    for (const line of String(stdout ?? '').split('\n')) {
      if (!/bond|slave|ens|enp|link.*(up|down)|carrier/i.test(line)) continue;
      const ts = line.match(/^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}T[\d:.+-Z]+)/)?.[1] || null;
      events.push({ timestamp: ts, line: line.slice(0, 200) });
    }
  } catch { /* optional */ }
  return { bonds, events: events.slice(-40) };
}

export function parsePsiPressure(text: unknown, resource = 'cpu') {
  const m = /some avg10=([\d.]+).*full avg10=([\d.]+)/.exec(String(text ?? ''));
  if (!m) return { resource, avg10: null, fullAvg10: null };
  return {
    resource,
    avg10: Number.parseFloat(m[1]),
    fullAvg10: Number.parseFloat(m[2]),
  };
}

export function parseBondPartnerMac(text: unknown): string[] {
  const macs: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /Permanent HW addr:\s*([0-9a-f:]+)/i.exec(line);
    if (m) macs.push(m[1].toLowerCase());
  }
  return macs;
}

export {
  buildInodePidMap,
  enrichSocketsWithPids,
  mapListeningPortsToProcesses,
} from './network-socket-map.js';


