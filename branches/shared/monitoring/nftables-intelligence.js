// nftables policy model: zones, chains, counters, and block-tracing hints.

export function parseNftRulesetSummary(text) {
  const tables = [];
  const chains = [];
  let currentTable = null;
  for (const line of String(text ?? '').split('\n')) {
    const table = /^\s*table\s+(\w+)\s+(\S+)/.exec(line);
    if (table) {
      currentTable = `${table[1]} ${table[2]}`;
      tables.push({ family: table[1], name: table[2] });
      continue;
    }
    const chain = /^\s*chain\s+(\S+)/.exec(line);
    if (chain && currentTable) {
      chains.push({ table: currentTable, name: chain[1] });
    }
  }
  return { tables, chains, tableCount: tables.length, chainCount: chains.length };
}

export function parseNftCounterLine(line) {
  const m = /counter\s+(\S+)\s+packets\s+(\d+)\s+bytes\s+(\d+)/.exec(String(line ?? ''));
  if (!m) return null;
  return { name: m[1], packets: Number.parseInt(m[2], 10), bytes: Number.parseInt(m[3], 10) };
}

export function suggestPacketTrace({ interface: iface, port, proto = 'tcp' } = {}) {
  const hints = [
    'nft monitor trace',
    'nft add rule inet filter input meta nftrace set 1',
  ];
  if (iface) hints.push(`Check interface ${iface} in forward/input chains`);
  if (port) hints.push(`Verify ${proto} dport ${port} accept rules exist before drop/reject`);
  return { hints, confidence: 0.7 };
}

export function classifyFirewallPosture({ tables = [], firewalldActive, ufwActive }) {
  if (firewalldActive) return { backend: 'firewalld', level: 'ok', note: 'firewalld manages nftables backend on Fedora' };
  if (ufwActive) return { backend: 'ufw', level: 'ok', note: 'UFW manages iptables/nftables on Ubuntu' };
  if (tables.length) return { backend: 'nftables', level: 'ok', note: `${tables.length} nft table(s) configured` };
  return { backend: 'none', level: 'info', note: 'No active firewall tables detected — host may accept all traffic' };
}