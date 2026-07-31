// Network diagnostics snapshot for Codex diagnostics.

import fs from 'fs/promises';
import path from 'path';
import { readSys } from '../sys-read.js';
import {
  aggregateSocketStates, buildInodePidMap, classifyBondHealth, classifySocketPressure, compareDnsLatency,
  enrichSocketsWithPids, getBondFailoverTimeline, mapListeningPortsToProcesses, parseBondingMii,
  parseBondPartnerMac, parseProcNetTcp,
} from './network-diagnostics-intelligence.js';

type CmdFn = (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

async function collectBonds() {
  const bonds: Array<ReturnType<typeof parseBondingMii>[number] & {
    readonly name: string;
    readonly health: ReturnType<typeof classifyBondHealth>;
    readonly partnerMacs: string[];
  }> = [];
  for (const entry of await listDir('/proc/net/bonding').catch(() => [])) {
    const text = await readSys(path.join('/proc/net/bonding', entry));
    if (!text) continue;
    const partnerMacs = parseBondPartnerMac(text);
    bonds.push(...parseBondingMii(text).map(b => ({
      ...b,
      name: entry,
      health: classifyBondHealth(b),
      partnerMacs,
    })));
  }
  return bonds;
}

export async function collectNetworkDiagnosticsSnapshot(cmd: CmdFn) {
  const execDig = async (binary: string, args: readonly string[]): Promise<string> => {
    const out = await cmd(binary, args, 6000);
    if (out == null) throw new Error(`${binary} failed`);
    return out;
  };

  const inodeMap = buildInodePidMap();
  const [bondTimeline, dnsCompare, listeners] = await Promise.all([
    getBondFailoverTimeline({ cmd: (b, a) => cmd(b, a) }),
    compareDnsLatency({ exec: execDig }),
    Promise.resolve(mapListeningPortsToProcesses(inodeMap)),
  ]);

  const bonds = await collectBonds();
  const tcpText = await readSys('/proc/net/tcp');
  const sockets = enrichSocketsWithPids(parseProcNetTcp(tcpText ?? ''), inodeMap);
  const aggregated = aggregateSocketStates(sockets);
  const topCloseWait = aggregated.find(r => (r.states.CLOSE_WAIT ?? 0) > 0);
  const socketPressure = classifySocketPressure(topCloseWait?.states ?? {});

  return {
    bonds: [...bonds, ...bondTimeline.bonds.map(b => ({ ...b, health: { level: 'ok', label: 'sysfs' } }))],
    bondEvents: bondTimeline.events,
    listeners: listeners.slice(0, 50),
    sockets: { aggregated: aggregated.slice(0, 15), pressure: socketPressure },
    dns: dnsCompare,
  };
}
