// systemd-networkd advanced topology — features 53–64.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import {
  parseNetworkdUnit,
  buildTopology,
  parseBondProc,
  parseNetworkctl,
  parseWgShow,
  buildVlanNetdev,
  NETWORK_DIRS,
} from './networkd-pure.js';
import type { NetworkdUnit } from './networkd-pure.js';
export * from './networkd-pure.js';

async function loadNetworkUnits() {
  const units: NetworkdUnit[] = [];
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
  let bonds: string[] = [];
  try {
    bonds = await fs.readdir('/proc/net/bonding');
  } catch {
    bonds = [];
  }
  const details: Array<{ readonly bond: string } & ReturnType<typeof parseBondProc>> = [];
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

