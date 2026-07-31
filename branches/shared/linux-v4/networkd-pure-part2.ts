// systemd-networkd pure helpers (part 2) — bond, networkctl, WireGuard, VLAN.

export function parseBondProc(text = '') {
  const mode = /Bonding Mode:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null;
  const active = /Currently Active Slave:\s*(\S+)/i.exec(text)?.[1] ?? null;
  const mii = /MII Status:\s*(\S+)/i.exec(text)?.[1] ?? null;
  interface BondSlave {
    readonly iface: string;
    mii: string | null;
    speed: string | null;
    aggregatorId?: string;
    partnerMac?: string | null;
  }
  const slaves: BondSlave[] = [];
  let cur: BondSlave | null = null;
  for (const line of String(text).split('\n')) {
    const slave = /^Slave Interface:\s*(\S+)/i.exec(line)?.[1];
    if (slave) {
      cur = { iface: slave, mii: null, speed: null };
      slaves.push(cur);
      continue;
    }
    if (!cur) continue;
    const slaveMii = /MII Status:\s*(\S+)/i.exec(line)?.[1];
    const speed = /Speed:\s*(.+)/i.exec(line)?.[1];
    const aggregatorId = /Aggregator ID:\s*(\d+)/i.exec(line)?.[1];
    if (slaveMii) cur.mii = slaveMii;
    if (speed) cur.speed = speed.trim();
    if (aggregatorId) cur.aggregatorId = aggregatorId;
    if (/partner mac|Partner Mac Address:\s*(\S+)/i.test(line)) {
      cur.partnerMac = /:\s*(\S+)\s*$/i.exec(line)?.[1] ?? null;
    }
  }
  return { mode, active, mii, slaves, lacp: /802\.3ad|LACP/i.test(text) };
}

export function parseNetworkctl(text = '') {
  const rows: Array<{
    readonly idx: string;
    readonly link: string;
    readonly type: string;
    readonly operational: string;
    readonly setup: string;
    readonly description: string;
  }> = [];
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
  interface WireguardPeer {
    readonly iface: string | null;
    readonly publicKey: string;
    endpoint?: string;
    allowedIps?: string;
    handshake?: string;
  }
  const peers: WireguardPeer[] = [];
  let iface: string | null = null;
  let cur: WireguardPeer | null = null;
  for (const line of String(text).split('\n')) {
    if (/^interface:\s*(\S+)/i.test(line)) {
      iface = /^interface:\s*(\S+)/i.exec(line)?.[1] ?? null;
      continue;
    }
    if (/^peer:\s*(\S+)/i.test(line)) {
      cur = { iface, publicKey: /^peer:\s*(\S+)/i.exec(line)?.[1] ?? '' };
      peers.push(cur);
      continue;
    }
    if (!cur) continue;
    const endpoint = /endpoint:\s*(.+)/i.exec(line)?.[1];
    const allowedIps = /allowed ips:\s*(.+)/i.exec(line)?.[1];
    const handshake = /latest handshake:\s*(.+)/i.exec(line)?.[1];
    if (endpoint) cur.endpoint = endpoint.trim();
    if (allowedIps) cur.allowedIps = allowedIps.trim();
    if (handshake) cur.handshake = handshake.trim();
  }
  return peers;
}

export function buildVlanNetdev(name: string, parent: string, id: unknown) {
  const vlanId = Number.parseInt(String(id ?? ''), 10);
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
