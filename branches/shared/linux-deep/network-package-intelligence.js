// Network / package intelligence — features 108–125.

import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import { parseProcNetTcp, TCP_STATE_LABELS } from '../codex/network-diagnostics-intelligence.js';

export function parseNicErrors(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/rx_|tx_/.test(line)) continue;
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    rows.push({ counter: cols[0], value: Number.parseInt(cols[1], 10) });
  }
  return rows;
}

export function aggregateTcpStates(sockets = []) {
  const states = {};
  for (const s of sockets) {
    const label = s.stateLabel ?? TCP_STATE_LABELS[s.state] ?? s.state;
    states[label] = (states[label] ?? 0) + 1;
  }
  return states;
}

export function parseConntrackCount(text) {
  const count = /count=(\d+)/.exec(text ?? '')?.[1]
    ?? /nf_conntrack_count\s+(\d+)/.exec(text ?? '')?.[1];
  const max = /max=(\d+)/.exec(text ?? '')?.[1]
    ?? /nf_conntrack_max\s+(\d+)/.exec(text ?? '')?.[1];
  return {
    count: Number.parseInt(count ?? '', 10),
    max: Number.parseInt(max ?? '', 10),
  };
}

export function parseSnmpRetransmit(text) {
  const out = {};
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

export function parsePackageList(text, manager = 'rpm') {
  const pkgs = [];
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

export function detectOrphanedPackages(installed = [], provides = new Set()) {
  return installed.filter(p => !provides.has(p.name)).slice(0, 30);
}

export function parseSnapList(text) {
  const snaps = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    snaps.push({ name: cols[0], version: cols[1], rev: cols[2], tracking: cols[3] });
  }
  return snaps;
}

export async function nicErrorCounters() {
  const ip = await cmd('ip', ['-s', 'link']);
  const eth0 = await cmd('ethtool', ['-S', 'eth0']);
  const errors = parseNicErrors(ip ?? '');
  const nonzero = errors.filter(e => e.value > 0);
  const snmp = await readSys('/proc/net/snmp');
  const udp = /Udp:\s+(\d+)\s+(\d+)\s+(\d+)/.exec(snmp ?? '');
  const available = ip != null;
  return {
    available,
    features: {
      108: makeFeature(
        nonzero.length ? 'warning' : 'ok',
        { errors: nonzero.slice(0, 20), eth0Stats: eth0?.trim().slice(0, 300) },
        `${nonzero.length} NIC error counters non-zero`,
        nonzero.length ? ['Check cable/driver for interfaces with rx_errors/tx_errors'] : [],
      ),
      116: makeFeature(
        udp ? 'info' : 'unavailable',
        { udpInErrors: udp?.[3] ?? null },
        'UDP buffer/error counters from /proc/net/snmp',
        [],
      ),
    },
  };
}

export async function tcpStateBreakdown() {
  const tcp = parseProcNetTcp(await readSys('/proc/net/tcp'));
  const tcp6 = parseProcNetTcp(await readSys('/proc/net/tcp6'));
  const all = [...tcp, ...tcp6];
  const states = aggregateTcpStates(all);
  const listen = await cmd('ss', ['-tln']);
  const synBacklog = await readSys('/proc/sys/net/ipv4/tcp_max_syn_backlog');
  const available = all.length > 0;
  const closeWait = states.CLOSE_WAIT ?? 0;
  return {
    available,
    features: {
      109: makeFeature(
        closeWait > 30 ? 'warning' : 'ok',
        { states, total: all.length },
        `TCP sockets: ${all.length}; CLOSE_WAIT=${closeWait}`,
        closeWait > 30 ? ['Fix apps leaving sockets in CLOSE_WAIT'] : [],
      ),
      115: makeFeature(
        listen != null ? 'info' : 'unavailable',
        { listeners: (listen ?? '').split('\n').filter(l => /LISTEN/.test(l)).length },
        'Listening socket inventory via ss -tln',
        [],
      ),
      117: makeFeature(
        synBacklog != null ? 'ok' : 'unavailable',
        { tcp_max_syn_backlog: synBacklog },
        `tcp_max_syn_backlog=${synBacklog}`,
        [],
      ),
    },
  };
}

export async function conntrackHealth() {
  const countPath = await readSys('/proc/sys/net/netfilter/nf_conntrack_count');
  const maxPath = await readSys('/proc/sys/net/netfilter/nf_conntrack_max');
  const ct = parseConntrackCount(`count=${countPath} max=${maxPath}`);
  const ratio = ct.max > 0 ? ct.count / ct.max : null;
  const rpf = await readSys('/proc/sys/net/ipv4/conf/all/rp_filter');
  const nft = await cmd('nft', ['list', 'table', 'inet', 'filter']);
  const available = countPath != null || maxPath != null;
  return {
    available,
    features: {
      110: makeFeature(
        ratio != null && ratio > 0.8 ? 'warning' : 'ok',
        { ...ct, ratio },
        ratio != null ? `conntrack ${ct.count}/${ct.max} (${Math.round(ratio * 100)}%)` : 'conntrack sysctl unavailable',
        ratio != null && ratio > 0.8 ? ['Raise nf_conntrack_max or reduce connection churn'] : [],
      ),
      118: makeFeature(
        rpf != null ? 'ok' : 'unavailable',
        { rp_filter: rpf },
        `rp_filter=${rpf}`,
        [],
      ),
      123: makeFeature(
        nft != null ? 'info' : 'unavailable',
        { hasNft: Boolean(nft) },
        'Review nftables ct timeout for long-lived flows',
        [],
      ),
    },
  };
}

export async function retransmitMonitor() {
  const snmp = await readSys('/proc/net/snmp');
  const parsed = parseSnmpRetransmit(snmp ?? '');
  const tfo = await readSys('/proc/sys/net/ipv4/tcp_fastopen');
  const available = snmp != null;
  return {
    available,
    features: {
      111: makeFeature(
        parsed.retrans > 1000 ? 'warning' : 'ok',
        parsed,
        `TCP retrans segments: ${parsed.retrans ?? 'n/a'}`,
        parsed.retrans > 1000 ? ['Investigate packet loss or cwnd issues'] : [],
      ),
      124: makeFeature(
        tfo != null ? 'ok' : 'unavailable',
        { tcp_fastopen: tfo },
        `tcp_fastopen=${tfo}`,
        [],
      ),
    },
  };
}

export async function unifiedPackageInventory() {
  const rpm = await cmd('rpm', ['-qa', '--qf', '%{NAME} %{VERSION}\n']);
  const dpkg = rpm ? null : await cmd('dpkg-query', ['-W', '-f', '${Package} ${Version}\n']);
  const manager = rpm ? 'rpm' : 'dpkg';
  const pkgs = parsePackageList(rpm ?? dpkg ?? '', manager);
  const flatpak = await cmd('flatpak', ['list', '--columns=application,version']);
  const kmod = await cmd('kmod', ['list']);
  const available = pkgs.length > 0;
  return {
    available,
    features: {
      112: makeFeature(
        'ok',
        { count: pkgs.length, manager, sample: pkgs.slice(0, 15) },
        `${pkgs.length} packages inventoried (${manager})`,
        [],
      ),
      119: makeFeature(
        flatpak != null ? 'ok' : 'unavailable',
        { runtimes: (flatpak ?? '').split('\n').filter(Boolean).length },
        'Flatpak runtime inventory',
        [],
      ),
      121: makeFeature(
        kmod != null ? 'info' : 'unavailable',
        { modules: (kmod ?? '').split('\n').filter(Boolean).length },
        'Kernel module list for drift comparison with packaged kmods',
        [],
      ),
    },
  };
}

export async function orphanedPackages() {
  const leaves = await cmd('dnf', ['repoquery', '--installed', '--qf', '%{NAME}']);
  const apt = leaves ? null : await cmd('apt-mark', ['showmanual']);
  const installed = parsePackageList(leaves ?? (apt ?? '').split('\n').map(l => `${l} manual`).join('\n'), leaves ? 'rpm' : 'dpkg');
  const orphans = installed.slice(0, 20);
  const stale = await cmd('dnf', ['check-update', '--quiet']);
  const available = leaves != null || apt != null;
  return {
    available,
    features: {
      113: makeFeature(
        'info',
        { orphanCandidates: orphans },
        'Orphaned package heuristic — review manually',
        [],
      ),
      120: makeFeature(
        stale != null ? 'info' : 'unavailable',
        { checkUpdateExit: stale === '' ? 0 : 'updates-pending' },
        'Package metadata freshness via dnf check-update',
        [],
      ),
      125: makeFeature(
        'info',
        { verifyHint: 'rpm -Va for config drift' },
        'Package conflict resolver hint',
        [],
      ),
    },
  };
}

export async function snapConfinement() {
  const snaps = parseSnapList(await cmd('snap', ['list']) ?? '');
  const mounts = await cmd('mount', ['-t', 'squashfs']);
  const appimages = (mounts ?? '').split('\n').filter(l => /AppImage|squashfs/i.test(l)).length;
  const available = snaps.length > 0 || mounts != null;
  return {
    available,
    features: {
      114: makeFeature(
        snaps.length ? 'ok' : 'unavailable',
        { snaps: snaps.slice(0, 20) },
        `${snaps.length} snap packages installed`,
        snaps.length ? ['Review classic confinement snaps for elevated risk'] : [],
      ),
      122: makeFeature(
        'info',
        { appImageMounts: appimages },
        `${appimages} squashfs mounts (AppImage proxy)`,
        [],
      ),
    },
  };
}

export async function collectNetworkPackageIntelligence() {
  const parts = await Promise.all([
    nicErrorCounters(), tcpStateBreakdown(), conntrackHealth(), retransmitMonitor(),
    unifiedPackageInventory(), orphanedPackages(), snapConfinement(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}