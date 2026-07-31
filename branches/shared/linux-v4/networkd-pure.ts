// systemd-networkd advanced topology — features 53–64.
// Pure + shared decls (async collectors live in networkd-intelligence.ts).

export const NETWORK_DIRS = Object.freeze([
  '/etc/systemd/network',
  '/run/systemd/network',
  '/usr/lib/systemd/network',
]);

export interface NetworkdUnitState {
  path: string;
  kind: string | null;
  name: string | null;
  matchName: string | null;
  dhcp: string | null;
  address: string[];
  vlanId: number | null;
  bondMode: string | null;
  bridge: string | null;
  wireguard: boolean;
  sections: string[];
}

function emptyUnit(filePath: string): NetworkdUnitState {
  return {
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
}

function applyNetworkdKey(unit: NetworkdUnitState, section: string | null, key: string, val: string): void {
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

export function parseNetworkdUnit(text = '', filePath = '') {
  const unit = emptyUnit(filePath);
  let section: string | null = null;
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
    applyNetworkdKey(unit, section, kv[1], kv[2]);
  }
  if (!unit.kind && filePath.endsWith('.netdev')) unit.kind = 'netdev';
  return unit;
}

export type NetworkdUnit = ReturnType<typeof parseNetworkdUnit>;

export function buildTopology(units: readonly NetworkdUnit[] = []) {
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
      const children = networks.filter(net =>
        net.matchName === n.name || (net.matchName && n.name && net.matchName.includes(n.name)));
      return children.map(c => ({ from: n.name, to: c.matchName || c.path, via: 'match' }));
    }),
  };
}

export {
  parseBondProc,
  parseNetworkctl,
  parseWgShow,
  buildVlanNetdev,
} from './networkd-pure-part2.js';
