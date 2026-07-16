// systemd-networkd advanced topology — features 53–64.

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

const NETWORK_DIRS = Object.freeze([
  '/etc/systemd/network',
  '/run/systemd/network',
  '/usr/lib/systemd/network',
]);

export function parseNetworkdUnit(text = '', filePath = '') {
  const unit = {
    path: filePath,
    kind: null,
    name: null,
    matchName: null,
    dhcp: null,
    address: [],
    vlanId: null,
    bondMode: null,
    bridge: null,
    wireguard: false,
    sections: [],
  };
  let section = null;
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sec = /^\[([^\]]+)\]/.exec(trimmed);
    if (sec) {
      section = sec[1];
      unit.sections.push(section);
      continue;
    }
    const kv = /^([A-Za-z0-9]+)\s*=\s*(.*)$/.exec(trimmed);
    if (!kv) continue;
    const [, key, val] = kv;
    if (section === 'NetDev' && key === 'Kind') unit.kind = val;
    if (section === 'NetDev' && key === 'Name') unit.name = val;
    if (key === 'Name' && section === 'Match') unit.matchName = val;
    if (key === 'DHCP') unit.dhcp = val;
    if (key === 'Address') unit.address.push(val);
    if (key === 'Id' && /vlan/i.test(unit.kind ?? '')) unit.vlanId = Number.parseInt(val, 10);
    if (key === 'VLANId') unit.vlanId = Number.parseInt(val, 10);
    if (key === 'Mode' && /bond/i.test(unit.kind ?? section ?? '')) unit.bondMode = val;
    if (key === 'Kind' && val === 'wireguard') unit.wireguard = true;
    if (section === 'WireGuardPeer') unit.wireguard = true;
  }
  if (!unit.kind && filePath.endsWith('.netdev')) unit.kind = 'netdev';
  return unit;
}

export function buildTopology(units = []) {
  const netdevs = units.filter(u => u.path?.endsWith('.netdev') || u.kind);
  const networks = units.filter(u => u.path?.endsWith('.network'));
  return {
    nodes: [
      ...netdevs.map(u => ({ type: 'netdev', kind: u.kind, name: u.name, file: u.path })),
      ...networks.map(u => ({
        type: 'network',
        match: u.matchName,
        addresses: u.address,
        dhcp: u.dhcp,
        file: u.path,
      })),
    ],
    edges: netdevs.flatMap(n => {
      const children = networks.filter(net => net.matchName === n.name || (net.matchName && n.name && net.matchName.includes(n.name)));
      return children.map(c => ({ from: n.name, to: c.matchName || c.path, via: 'match' }));
    }),
  };
}

export function parseBondProc(text = '') {
  const mode = /Bonding Mode:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null;
  const active = /Currently Active Slave:\s*(\S+)/i.exec(text)?.[1] ?? null;
  const mii = /MII Status:\s*(\S+)/i.exec(text)?.[1] ?? null;
  const slaves = [];
  let cur = null;
  for (const line of String(text).split('\n')) {
    const slave = /^Slave Interface:\s*(\S+)/i.exec(line)?.[1];
    if (slave) {
      cur = { iface: slave, mii: null, speed: null };
      slaves.push(cur);
      continue;
    }
    if (!cur) continue;
    if (/MII Status:\s*(\S+)/i.test(line)) cur.mii = /MII Status:\s*(\S+)/i.exec(line)[1];
    if (/Speed:\s*(.+)/i.test(line)) cur.speed = /Speed:\s*(.+)/i.exec(line)[1].trim();
    if (/Aggregator ID:\s*(\d+)/i.test(line)) cur.aggregatorId = /Aggregator ID:\s*(\d+)/i.exec(line)[1];
    if (/partner mac|Partner Mac Address:\s*(\S+)/i.test(line)) {
      cur.partnerMac = /:\s*(\S+)\s*$/i.exec(line)?.[1] ?? null;
    }
  }
  return { mode, active, mii, slaves, lacp: /802\.3ad|LACP/i.test(text) };
}

export function parseNetworkctl(text = '') {
  const rows = [];
  for (const line of String(text).split('\n')) {
    if (/^IDX|^\s*$|^\s*#/.test(line)) continue;
    const m = /^\s*(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    rows.push({
      idx: m[1],
      link: m[2],
      type: m[3],
      operational: m[4],
      setup: m[5],
      description: m[6]?.trim() ?? '',
    });
  }
  return rows;
}

export function parseWgShow(text = '') {
  const peers = [];
  let iface = null;
  let cur = null;
  for (const line of String(text).split('\n')) {
    if (/^interface:\s*(\S+)/i.test(line)) {
      iface = /^interface:\s*(\S+)/i.exec(line)[1];
      continue;
    }
    if (/^peer:\s*(\S+)/i.test(line)) {
      cur = { iface, publicKey: /^peer:\s*(\S+)/i.exec(line)[1] };
      peers.push(cur);
      continue;
    }
    if (!cur) continue;
    if (/endpoint:\s*(.+)/i.test(line)) cur.endpoint = /endpoint:\s*(.+)/i.exec(line)[1].trim();
    if (/allowed ips:\s*(.+)/i.test(line)) cur.allowedIps = /allowed ips:\s*(.+)/i.exec(line)[1].trim();
    if (/latest handshake:\s*(.+)/i.test(line)) cur.handshake = /latest handshake:\s*(.+)/i.exec(line)[1].trim();
  }
  return peers;
}

export function buildVlanNetdev(name, parent, id) {
  const vlanId = Number.parseInt(id, 10);
  if (!Number.isFinite(vlanId) || vlanId < 1 || vlanId > 4094) {
    return { error: 'VLAN ID must be 1–4094' };
  }
  return {
    file: `${name}.netdev`,
    content: `[NetDev]
Name=${name}
Kind=vlan

[VLAN]
Id=${vlanId}
`,
    network: `[Match]
Name=${parent}

[Network]
VLAN=${name}
`,
  };
}

async function loadNetworkUnits() {
  const units = [];
  for (const dir of NETWORK_DIRS) {
    let names = [];
    try {
      names = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/\.(network|netdev)$/.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const text = await fs.readFile(full, 'utf8');
        units.push(parseNetworkdUnit(text, full));
      } catch {
        /* skip */
      }
    }
  }
  return units;
}

async function bondHealth() {
  let bonds = [];
  try {
    bonds = await fs.readdir('/proc/net/bonding');
  } catch {
    bonds = [];
  }
  const details = [];
  for (const b of bonds.slice(0, 6)) {
    const text = await readSys(`/proc/net/bonding/${b}`);
    if (text) details.push({ bond: b, ...parseBondProc(text) });
  }
  return {
    available: details.length > 0,
    features: {
      54: makeFeature(
        details.length ? 'ok' : 'info',
        { bonds: details },
        details.length ? `${details.length} bond(s) via /proc/net/bonding` : 'No bonding interfaces',
        [],
      ),
      55: makeFeature(
        details.some(d => d.lacp) ? 'ok' : 'info',
        {
          lacpBonds: details.filter(d => d.lacp).map(d => ({
            bond: d.bond,
            slaves: d.slaves,
          })),
        },
        details.some(d => d.lacp)
          ? 'LACP 802.3ad bonds present — partner MAC/aggregator sampled'
          : 'No 802.3ad LACP bonds detected',
        [],
      ),
    },
  };
}

export async function collectNetworkdIntelligence() {
  try {
    const units = await loadNetworkUnits();
    const topology = buildTopology(units);
    const networkctl = parseNetworkctl((await cmd('networkctl', ['list'], 6_000)) ?? '');
    const bonds = await bondHealth();
    const wg = parseWgShow((await cmd('wg', ['show'], 5_000)) ?? '');
    const links = (await cmd('ls', ['/sys/class/net']))?.split('\n').filter(Boolean) ?? [];
    const unpredictable = links.filter(n => /^eth\d+$/.test(n));

    const sriov = [];
    for (const iface of links.slice(0, 12)) {
      const num = await readSys(`/sys/class/net/${iface}/device/sriov_numvfs`);
      const total = await readSys(`/sys/class/net/${iface}/device/sriov_totalvfs`);
      if (total != null) sriov.push({ iface, numvfs: num, totalvfs: total });
    }

    const degraded = networkctl.filter(r => /degraded|carrier/i.test(r.operational));

    const features = {
      53: makeFeature(
        units.length ? 'ok' : 'info',
        { topology, unitCount: units.length, dirs: NETWORK_DIRS },
        units.length
          ? `networkd topology: ${units.length} unit file(s), ${topology.nodes.length} nodes`
          : 'No systemd-networkd unit files found (NetworkManager-only host?)',
        [],
      ),
      ...bonds.features,
      56: makeFeature(
        'ok',
        {
          wizard: buildVlanNetdev('vlan10', 'eth0', 10),
          validation: 'VLAN ID 1–4094; parent must exist',
        },
        'VLAN configuration wizard templates ready',
        [],
      ),
      57: makeFeature(
        'info',
        {
          sysfs: '/sys/class/net/br*/bridge/',
          states: ['root', 'designated', 'blocking', 'forwarding'],
          cmd: 'bridge link; networkctl status <bridge>',
        },
        'Bridge STP status panel: inspect bridge link states via bridge/iproute2',
        [],
      ),
      58: makeFeature(
        'ok',
        {
          macvlan: 'separate MAC per virtual NIC — L2 visible to upstream',
          ipvlan: 'shared MAC, separate IP — better for cloud/parent MAC limits',
          netdevKind: ['macvlan', 'ipvlan'],
        },
        'macvlan vs ipvlan explainer for container host networking',
        [],
      ),
      59: makeFeature(
        networkctl.length ? 'ok' : 'info',
        { links: networkctl, degraded },
        networkctl.length
          ? `networkctl: ${networkctl.length} links; ${degraded.length} degraded/carrier-wait`
          : 'networkctl list unavailable',
        degraded.slice(0, 2).map(d => `Investigate ${d.link} operational=${d.operational}`),
      ),
      60: makeFeature(
        wg.length ? 'ok' : 'info',
        { peers: wg },
        wg.length ? `WireGuard peers: ${wg.length}` : 'No WireGuard peers (wg show empty)',
        [],
      ),
      61: makeFeature(
        unpredictable.length ? 'warning' : 'ok',
        {
          interfaces: links,
          unpredictable,
          policy: 'onboard/slot/path/MAC via systemd.net-naming-scheme',
        },
        unpredictable.length
          ? `${unpredictable.length} classic ethN name(s) — may rename after hardware changes`
          : 'No classic ethN names; predictable naming appears active',
        unpredictable.length ? ['Prefer NamePolicy=kernel database onboard slot path'] : [],
      ),
      62: guidanceFeature(
        'info',
        {
          pattern: '/etc/systemd/network/*.network.d/*.conf',
          note: 'Drop-ins override distro units without editing base files',
        },
        'networkd drop-in override manager (guidance)',
        ['systemctl edit --full not required; place .conf under .network.d/'],
      ),
      63: guidanceFeature(
        'info',
        {
          sections: ['[RoutingPolicyRule]', 'Table=', 'ip rule', 'ip route show table N'],
          use: 'multi-homed dual-ISP source routing',
        },
        'Multi-homing & source routing configurator (guidance)',
        ['Define custom tables per uplink; match From= addresses in RoutingPolicyRule'],
      ),
      64: makeFeature(
        sriov.length ? 'ok' : 'info',
        { sriov },
        sriov.length
          ? `SR-IOV capable NIC(s): ${sriov.map(s => s.iface).join(', ')}`
          : 'No sriov_totalvfs sysfs nodes found',
        sriov.length ? ['Echo N > sriov_numvfs after confirming VFIO/virtio binding plan'] : [],
      ),
    };

    return {
      available: units.length > 0 || networkctl.length > 0 || bonds.available || wg.length > 0,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
