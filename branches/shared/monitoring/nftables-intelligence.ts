// nftables policy model: zones, chains, counters, and block-tracing hints.

export interface NftTable {
  family: string;
  name: string;
}

export interface NftChain {
  table: string;
  name: string;
}

export function parseNftRulesetSummary(text: unknown) {
  const tables: NftTable[] = [];
  const chains: NftChain[] = [];
  let currentTable: string | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const table = /^\s*table\s+(\w+)\s+(\S+)/.exec(line);
    const family = table?.[1];
    const tableName = table?.[2];
    if (family && tableName) {
      currentTable = `${family} ${tableName}`;
      tables.push({ family, name: tableName });
      continue;
    }
    const chain = /^\s*chain\s+(\S+)/.exec(line);
    const chainName = chain?.[1];
    if (chainName && currentTable) {
      chains.push({ table: currentTable, name: chainName });
    }
  }
  return { tables, chains, tableCount: tables.length, chainCount: chains.length };
}

export function parseNftCounterLine(line: unknown) {
  const match = /counter\s+(\S+)\s+packets\s+(\d+)\s+bytes\s+(\d+)/.exec(String(line ?? ''));
  const name = match?.[1];
  const packets = Number.parseInt(match?.[2] ?? '', 10);
  const bytes = Number.parseInt(match?.[3] ?? '', 10);
  if (!name || !Number.isSafeInteger(packets) || !Number.isSafeInteger(bytes)) return null;
  return { name, packets, bytes };
}

export function suggestPacketTrace({
  interface: iface,
  port,
  proto = 'tcp',
}: { interface?: string; port?: number; proto?: 'tcp' | 'udp' } = {}) {
  const hints: string[] = [
    'nft monitor trace',
    'nft add rule inet filter input meta nftrace set 1',
  ];
  if (iface) hints.push(`Check interface ${iface} in forward/input chains`);
  if (port) hints.push(`Verify ${proto} dport ${port} accept rules exist before drop/reject`);
  return { hints, confidence: 0.7 };
}

export function classifyFirewallPosture({
  tables = [],
  firewalldActive,
  ufwActive,
}: {
  tables?: readonly unknown[];
  firewalldActive?: unknown;
  ufwActive?: unknown;
}) {
  if (firewalldActive) return { backend: 'firewalld', level: 'ok', note: 'firewalld manages nftables backend on Fedora' };
  if (ufwActive) return { backend: 'ufw', level: 'ok', note: 'UFW manages iptables/nftables on Ubuntu' };
  if (tables.length) return { backend: 'nftables', level: 'ok', note: `${tables.length} nft table(s) configured` };
  return { backend: 'none', level: 'info', note: 'No active firewall tables detected — host may accept all traffic' };
}
