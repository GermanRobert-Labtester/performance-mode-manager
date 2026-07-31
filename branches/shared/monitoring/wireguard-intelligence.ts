// WireGuard MTU/MSS helper and tunnel health parsing.

export interface WireGuardPeer {
  publicKey: string;
  endpoint?: string;
  allowedIps?: string;
  latestHandshake?: string;
  transfer?: string;
}

export interface WireGuardInterface {
  name: string;
  publicKey?: string;
  peers: WireGuardPeer[];
}

function applyWgField(current: WireGuardInterface, currentPeer: WireGuardPeer | null, line: string): void {
  const pub = /^\s*public key:\s+(\S+)/.exec(line);
  if (pub?.[1] && !currentPeer) {
    current.publicKey = pub[1];
    return;
  }
  if (!currentPeer) return;
  const ep = /^\s*endpoint:\s+(\S+)/.exec(line);
  if (ep?.[1]) {
    currentPeer.endpoint = ep[1];
    return;
  }
  const allowed = /^\s*allowed ips:\s+(.+)/.exec(line);
  if (allowed?.[1]) {
    currentPeer.allowedIps = allowed[1].trim();
    return;
  }
  const handshake = /^\s*latest handshake:\s+(.+)/.exec(line);
  if (handshake?.[1]) {
    currentPeer.latestHandshake = handshake[1].trim();
    return;
  }
  const transfer = /^\s*transfer:\s+(.+)/.exec(line);
  if (transfer?.[1]) currentPeer.transfer = transfer[1].trim();
}

export function parseWgShow(text: unknown): WireGuardInterface[] {
  const interfaces: WireGuardInterface[] = [];
  let current: WireGuardInterface | null = null;
  let currentPeer: WireGuardPeer | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const interfaceName = /^interface:\s+(\S+)/.exec(line)?.[1];
    if (interfaceName) {
      current = { name: interfaceName, peers: [] };
      currentPeer = null;
      interfaces.push(current);
      continue;
    }
    if (!current) continue;
    const peerKey = /^peer:\s+(\S+)/.exec(line)?.[1];
    if (peerKey) {
      currentPeer = { publicKey: peerKey };
      current.peers.push(currentPeer);
      continue;
    }
    applyWgField(current, currentPeer, line);
  }
  return interfaces;
}

export function recommendWireGuardMtu({
  pathMtu = 1500,
  overhead = 80,
}: { pathMtu?: number; overhead?: number } = {}) {
  const tunnelMtu = Math.max(1280, pathMtu - overhead);
  const mss = tunnelMtu - 40;
  return {
    recommendedMtu: tunnelMtu,
    recommendedMss: mss,
    nftMssClamp: `tcp flags syn tcp option maxseg size set rt mtu`,
    wgConfig: `MTU = ${tunnelMtu}`,
    confidence: pathMtu < 1500 ? 0.85 : 0.7,
    sideEffects: ['MSS clamp affects all TCP through tunnel — verify PMTU black holes'],
    note: 'Start with path MTU probe (ping -M do -s <size>) then set WG MTU 80 bytes below path MTU',
  };
}

export function classifyWireGuardHealth(interfaces: readonly WireGuardInterface[] = []) {
  if (!interfaces.length) return { level: 'unknown', active: false };
  const peers = interfaces.flatMap((item) => item.peers);
  const stale = peers.filter((peer) => (
    peer.latestHandshake && /day|week|month/.test(peer.latestHandshake)
  ));
  if (stale.length) return { level: 'warning', active: true, note: 'Some peers have stale handshakes' };
  return { level: 'ok', active: true, peerCount: peers.length };
}
