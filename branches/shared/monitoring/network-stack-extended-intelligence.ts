// Network bonds, ethtool, chrony, XDP, socket buffers, VLAN/bridge topology.

export interface BondingInfo {
  mode: string;
  slaves?: string[];
  miiStatus?: string;
  activeSlave?: string;
}

function applyBondingDetail(current: BondingInfo, line: string): void {
  if (line.startsWith('Slave Interface:')) {
    current.slaves = current.slaves ?? [];
    const slave = line.slice('Slave Interface:'.length).trim();
    if (slave) current.slaves.push(slave);
    return;
  }
  if (line.startsWith('MII Status:')) {
    current.miiStatus = line.split(':')[1]?.trim();
    return;
  }
  if (line.startsWith('Currently Active Slave:')) {
    current.activeSlave = line.split(':')[1]?.trim();
  }
}

export function parseBondingProc(text: unknown): BondingInfo[] {
  const bonds: BondingInfo[] = [];
  let current: BondingInfo | null = null;
  for (const line of String(text ?? '').split('\n')) {
    if (line.startsWith('Bonding Mode:')) {
      if (current) bonds.push(current);
      current = { mode: line.slice('Bonding Mode:'.length).trim() };
      continue;
    }
    if (current) applyBondingDetail(current, line);
  }
  if (current) bonds.push(current);
  return bonds;
}

export interface EthtoolRings {
  rx?: number;
  tx?: number;
}

export function parseEthtoolRing(text: unknown): EthtoolRings {
  const rings: EthtoolRings = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(RX|TX)\s*:\s*(\d+)/i.exec(line.trim());
    if (match) rings[match[1].toLowerCase() as 'rx' | 'tx'] = Number.parseInt(match[2], 10);
  }
  return rings;
}

export function adviseEthtoolTuning({
  rx = 256,
  tx = 256,
  throughputGbps = 1,
}: { rx?: number; tx?: number; throughputGbps?: number } = {}) {
  const suggestions: string[] = [];
  if (throughputGbps >= 10 && rx < 4096) suggestions.push('Raise RX ring toward 4096 for 10G+ throughput.');
  if (rx < 512) suggestions.push('Consider larger RX ring if packet drops appear in ethtool -S.');
  return { rx, tx, suggestions, profile: throughputGbps >= 10 ? 'datacenter' : 'desktop' };
}

export function parseChronyTracking(text: unknown) {
  const fields: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s*:\s*(.+)/.exec(line.trim());
    if (match) fields[match[1]] = match[2].trim();
  }
  const offset = Number.parseFloat(fields['Last offset'] ?? fields['System time'] ?? '');
  return {
    reference: fields['Reference ID'] ?? fields['Stratum'] ?? null,
    stratum: Number.parseInt(fields['Stratum'] ?? '', 10) || null,
    offsetMs: Number.isFinite(offset) ? offset * 1000 : null,
    rmsOffset: fields['RMS offset'] ?? null,
    healthy: Number.isFinite(offset) ? Math.abs(offset) < 0.05 : null,
  };
}

export function parseChronySources(text: unknown) {
  const sources: Array<{ state: string; name: string; reachable: boolean }> = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    sources.push({ state: cols[0], name: cols[1], reachable: cols[0] !== '?' });
  }
  const healthy = sources.filter(s => s.reachable && /^[*+#-]/.test(s.state)).length;
  return { sources, healthyCount: healthy, lowDiversity: healthy < 3 };
}

export function parseBpftoolProgList(text: unknown) {
  const progs: Array<{ id: string; type: string; name: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) progs.push({ id: match[1], type: match[2], name: match[4] });
  }
  return progs;
}

export function parseSocketBufferPressure(
  sysctl: { rmemMax?: number | null; wmemMax?: number | null } = {},
  ssOutput: unknown = '',
) {
  const drops = (String(ssOutput ?? '').match(/drops/gi) ?? []).length;
  return {
    rmemMax: sysctl.rmemMax ?? null,
    wmemMax: sysctl.wmemMax ?? null,
    dropMentions: drops,
    pressured: drops > 0,
    suggestion: drops > 0 ? 'Raise net.core.rmem_max / wmem_max if application buffers exhaust.' : null,
  };
}

export function parseBridgeVlan(text: unknown) {
  const interfaces: Array<{ index: string; name: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\d+):\s*(\S+):/.exec(line.trim());
    if (match) interfaces.push({ index: match[1], name: match[2] });
  }
  return { interfaces, count: interfaces.length };
}

export function parseRpsConfig(cpusMask: unknown) {
  const mask = typeof cpusMask === 'string' && cpusMask.trim() ? cpusMask.trim() : '0';
  return {
    mask,
    enabled: mask !== '0',
    hint: 'Set rps_cpus to spread RX processing across cores on multi-queue NICs.',
  };
}
