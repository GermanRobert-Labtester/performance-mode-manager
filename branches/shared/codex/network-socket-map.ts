// Inode/PID socket mapping helpers for network diagnostics.

import fs from 'fs';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';
import type { TcpSocket } from './network-diagnostics-intelligence.js';

interface ProcessOwner {
  readonly pid: number;
  readonly comm: string | null;
}

function readSysFile(filePath: string, maxBytes = 65536): string | null {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return fs.readFileSync(safe, 'utf8').slice(0, maxBytes);
  } catch {
    return null;
  }
}

function scanProcessSocketInodes(
  pid: string,
  map: Map<string, ProcessOwner>,
): void {
  const fdDir = path.join('/proc', pid, 'fd');
  let fds: string[];
  try { fds = fs.readdirSync(fdDir); } catch { return; }
  const comm = readSysFile(path.join('/proc', pid, 'comm'), 64)?.trim() ?? null;
  for (const fd of fds) {
    try {
      const target = fs.readlinkSync(path.join(fdDir, fd));
      const sock = /^socket:\[(\d+)\]$/.exec(target);
      if (sock) map.set(sock[1], { pid: Number.parseInt(pid, 10), comm });
    } catch { /* skip */ }
  }
}

export function buildInodePidMap(): Map<string, ProcessOwner> {
  const map = new Map<string, ProcessOwner>();
  const proc = '/proc';
  if (!fs.existsSync(proc)) return map;
  for (const pid of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    scanProcessSocketInodes(pid, map);
  }
  return map;
}

export function enrichSocketsWithPids(
  sockets: readonly TcpSocket[] = [],
  inodeMap: ReadonlyMap<string, ProcessOwner> | null = null,
): Array<TcpSocket & { pid: number | null; comm: string | null }> {
  const map = inodeMap ?? buildInodePidMap();
  return sockets.map(sock => {
    const owner = map.get(String(sock.inode));
    return {
      ...sock,
      pid: owner?.pid ?? null,
      comm: owner?.comm ?? null,
    };
  });
}

function mapInodeToPid(inode: string | undefined): number | null {
  const proc = '/proc';
  if (!fs.existsSync(proc)) return null;
  for (const pid of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    const fdDir = path.join(proc, pid, 'fd');
    let fds: string[];
    try { fds = fs.readdirSync(fdDir); } catch { continue; }
    for (const fd of fds) {
      try {
        const target = fs.readlinkSync(path.join(fdDir, fd));
        if (target === `socket:[${inode}]`) return Number.parseInt(pid, 10);
      } catch { /* skip */ }
    }
  }
  return null;
}

export function mapListeningPortsToProcesses(inodeMap: ReadonlyMap<string, ProcessOwner> | null = null) {
  const raw = readSysFile('/proc/net/tcp', 262144);
  const map = inodeMap ?? buildInodePidMap();
  const listeners: Array<{
    port: number | null;
    inode: string | undefined;
    pid: number | null;
    comm: string | null;
    state: 'LISTEN';
  }> = [];
  for (const line of String(raw ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 10) continue;
    const state = Number.parseInt(cols[3], 16);
    if (state !== 1) continue;
    const portHex = cols[1]?.split(':')[1];
    const port = portHex ? Number.parseInt(portHex, 16) : null;
    const inode = cols[9];
    const owner = map.get(String(inode));
    const pid = owner?.pid ?? (inodeMap ? null : mapInodeToPid(inode));
    const comm = owner?.comm ?? (pid ? readSysFile(`/proc/${pid}/comm`, 64)?.trim() ?? null : null);
    listeners.push({ port, inode, pid, comm, state: 'LISTEN' });
  }
  return listeners.sort((a, b) => (a.port || 0) - (b.port || 0));
}
