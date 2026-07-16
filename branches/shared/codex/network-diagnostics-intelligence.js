// Network bond health, TCP socket states, DNS latency benchmarking.

import fs from 'fs';
import path from 'path';
import { assertSafeSystemPath } from '../safe-path.js';

function readSysFile(filePath, maxBytes = 65536) {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return fs.readFileSync(safe, 'utf8').slice(0, maxBytes);
  } catch {
    return null;
  }
}

export const TCP_STATE_LABELS = Object.freeze({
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

export function parseBondingMii(text) {
  const bonds = [];
  let current = null;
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

export function classifyBondHealth(bond) {
  const slaves = bond.slaves ?? [];
  const up = slaves.filter(s => s.up).length;
  if (up === 0) return { level: 'critical', label: 'failed' };
  if (up < slaves.length) return { level: 'warning', label: 'degraded' };
  return { level: 'ok', label: 'healthy' };
}

export function parseProcNetTcp(text) {
  const sockets = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const state = cols[3]?.toUpperCase();
    sockets.push({ local: cols[1], remote: cols[2], state, stateLabel: TCP_STATE_LABELS[state] ?? state, inode: cols[9] });
  }
  return sockets;
}

export function aggregateSocketStates(sockets = []) {
  const byProcess = new Map();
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

export function classifySocketPressure(states = {}) {
  const hints = [];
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

export function buildDnsLatencyHistogram(samples = [], bucketMs = 50) {
  const buckets = new Map();
  for (const s of samples) {
    if (!Number.isFinite(s.latencyMs)) continue;
    const b = Math.floor(s.latencyMs / bucketMs) * bucketMs;
    buckets.set(b, (buckets.get(b) ?? 0) + 1);
  }
  const histogram = [...buckets.entries()]
    .map(([ms, count]) => ({ ms, count }))
    .sort((a, b) => a.ms - b.ms);
  const latencies = samples.map(s => s.latencyMs).filter(Number.isFinite);
  const p50 = percentile(latencies, 0.5);
  const p95 = percentile(latencies, 0.95);
  return { histogram, p50, p95, sampleCount: latencies.length };
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[idx];
}

export function diagnoseDnsLatency({ p50, p95, dotEnabled = false, upstreamSlowest = null }) {
  const hints = [];
  if (Number.isFinite(p95) && p95 > 500) hints.push('Very slow DNS — check upstream resolver health');
  if (dotEnabled && Number.isFinite(p50) && p50 > 80) hints.push('DNS-over-TLS adds measurable handshake overhead');
  if (upstreamSlowest) hints.push(`Slowest upstream: ${upstreamSlowest}`);
  return hints;
}

export function readBondSlaves() {
  const bonds = [];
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

export async function getBondFailoverTimeline({ journalLines = 200, cmd = null } = {}) {
  const bonds = readBondSlaves();
  const events = [];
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

export function parsePsiPressure(text, resource = 'cpu') {
  const m = /some avg10=([\d.]+).*full avg10=([\d.]+)/.exec(String(text ?? ''));
  if (!m) return { resource, avg10: null, fullAvg10: null };
  return {
    resource,
    avg10: Number.parseFloat(m[1]),
    fullAvg10: Number.parseFloat(m[2]),
  };
}

export function buildInodePidMap() {
  const map = new Map();
  const proc = '/proc';
  if (!fs.existsSync(proc)) return map;
  for (const pid of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    const fdDir = path.join(proc, pid, 'fd');
    let fds;
    try { fds = fs.readdirSync(fdDir); } catch { continue; }
    const comm = readSysFile(path.join(proc, pid, 'comm'), 64)?.trim() ?? null;
    for (const fd of fds) {
      try {
        const target = fs.readlinkSync(path.join(fdDir, fd));
        const sock = /^socket:\[(\d+)\]$/.exec(target);
        if (sock) map.set(sock[1], { pid: Number.parseInt(pid, 10), comm });
      } catch { /* skip */ }
    }
  }
  return map;
}

export function enrichSocketsWithPids(sockets = [], inodeMap = null) {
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

export function parseBondPartnerMac(text) {
  const macs = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /Permanent HW addr:\s*([0-9a-f:]+)/i.exec(line);
    if (m) macs.push(m[1].toLowerCase());
  }
  return macs;
}

function mapInodeToPid(inode) {
  const proc = '/proc';
  if (!fs.existsSync(proc)) return null;
  for (const pid of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    const fdDir = path.join(proc, pid, 'fd');
    let fds;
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

export function mapListeningPortsToProcesses(inodeMap = null) {
  const raw = readSysFile('/proc/net/tcp', 262144);
  const map = inodeMap ?? buildInodePidMap();
  const listeners = [];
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
    const comm = owner?.comm ?? (pid ? readSysFile(`/proc/${pid}/comm`, 64)?.trim() : null);
    listeners.push({ port, inode, pid, comm, state: 'LISTEN' });
  }
  return listeners.sort((a, b) => (a.port || 0) - (b.port || 0));
}

export async function benchmarkResolvectl({ exec = null } = {}) {
  if (!exec) return { available: false };
  const start = Date.now();
  try {
    await exec('resolvectl', ['query', 'example.com']);
    return { available: true, latencyMs: Date.now() - start, ok: true };
  } catch (err) {
    return { available: true, latencyMs: null, ok: false, error: err?.message };
  }
}

export async function compareDnsLatency({ exec = null } = {}) {
  const targets = [
    { id: 'system', args: ['+time=2', '+tries=1', 'example.com'] },
    { id: 'cloudflare', args: ['-4', '+time=2', '+tries=1', '@1.1.1.1', 'example.com'] },
    { id: 'google', args: ['-4', '+time=2', '+tries=1', '@8.8.8.8', 'example.com'] },
    { id: 'quad9', args: ['-4', '+time=2', '+tries=1', '@9.9.9.9', 'example.com'] },
  ];
  const results = [];
  for (const t of targets) {
    const start = Date.now();
    try {
      if (exec) await exec('dig', t.args);
      results.push({ id: t.id, latencyMs: Date.now() - start, ok: true });
    } catch (err) {
      results.push({ id: t.id, latencyMs: null, ok: false, error: err?.message });
    }
  }
  const ok = results.filter(r => r.ok && r.latencyMs != null);
  const system = ok.find(r => r.id === 'system');
  const recommendations = [];
  if (system && ok.length > 1) {
    const best = ok.reduce((a, b) => (a.latencyMs < b.latencyMs ? a : b));
    if (best.id !== 'system' && system.latencyMs - best.latencyMs > 15) {
      recommendations.push(`System resolver slower than ${best.id} by ~${system.latencyMs - best.latencyMs}ms`);
    }
  }
  let dotComparison = { available: false };
  if (exec) {
    try {
      const plainStart = Date.now();
      await exec('dig', ['+time=2', 'example.com']);
      const plainMs = Date.now() - plainStart;
      const dotStart = Date.now();
      await exec('kdig', ['+tls', '@1.1.1.1', 'example.com']);
      const dotMs = Date.now() - dotStart;
      dotComparison = { available: true, plainMs, dotMs, deltaMs: dotMs - plainMs };
      if (dotMs - plainMs > 30) recommendations.push('DNS-over-TLS adds measurable latency on this path');
    } catch { /* kdig optional */ }
  }
  const resolvectl = await benchmarkResolvectl({ exec });
  if (resolvectl.ok && Number.isFinite(resolvectl.latencyMs)) {
    results.push({ id: 'resolvectl', latencyMs: resolvectl.latencyMs, ok: true });
  }
  const hist = buildDnsLatencyHistogram(results.filter(r => r.ok));
  return { results, dotComparison, resolvectl, recommendations, histogram: hist, hints: diagnoseDnsLatency(hist) };
}