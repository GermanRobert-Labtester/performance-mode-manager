// NIC hardware offload management — features 75–82.

import {
  cmd, readSys, makeFeature, emptyCollector,
} from './helpers.js';

export function parseEthtoolFeatures(text = '') {
  const features: Record<string, { readonly enabled: boolean; readonly fixed: boolean }> = {};
  for (const line of String(text).split('\n')) {
    const m = /^([a-z0-9_-]+):\s+(on|off)\s*(\[fixed\])?/i.exec(line.trim());
    if (!m) continue;
    features[m[1]] = {
      enabled: m[2].toLowerCase() === 'on',
      fixed: Boolean(m[3]),
    };
  }
  return features;
}

export function parseEthtoolCoalesce(text: unknown = {}) {
  if (text && typeof text === 'object' && Reflect.get(text, 'rx-usecs') !== undefined) return text as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /^([A-Za-z0-9 _-]+):\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    const key = m[1].trim().toLowerCase().replace(/\s+/g, '-');
    out[key] = m[2];
  }
  return out;
}

export function parseEthtoolDriver(text = '') {
  return {
    driver: /driver:\s*(\S+)/i.exec(text)?.[1] ?? null,
    version: /version:\s*(\S+)/i.exec(text)?.[1] ?? null,
    firmware: /firmware-version:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null,
    bus: /bus-info:\s*(\S+)/i.exec(text)?.[1] ?? null,
  };
}

type OffloadFeatures = Readonly<Record<string, { readonly enabled?: boolean; readonly fixed?: boolean } | undefined>>;
export function lroVsGroAdvice(features: OffloadFeatures = {}) {
  const lro = features['rx-lro'] ?? features.lro;
  const gro = features['rx-gro'] ?? features.gro;
  return {
    lroEnabled: lro?.enabled ?? null,
    groEnabled: gro?.enabled ?? null,
    advice: lro?.enabled
      ? 'LRO enabled — unsafe if host forwards IP; prefer GRO'
      : 'LRO off (typical); GRO is the safe aggregation path for routers/hosts',
  };
}

export function tsoTunnelRisk({ features = {}, tunnels = [] }: {
  readonly features?: OffloadFeatures;
  readonly tunnels?: readonly string[];
}) {
  const tso = features['tcp-segmentation-offload'] ?? features.tso;
  const gso = features['generic-segmentation-offload'] ?? features.gso;
  const hasTunnel = tunnels.length > 0;
  const risk = hasTunnel && tso?.enabled;
  return {
    tso: tso?.enabled ?? null,
    gso: gso?.enabled ?? null,
    tunnels,
    risk: Boolean(risk),
    message: risk
      ? 'TSO enabled with tunnels present — verify tunnel GSO/TSO offload support'
      : 'No TSO/tunnel conflict detected from samples',
  };
}

async function listIfaces() {
  const out = await cmd('ls', ['/sys/class/net']);
  return (out ?? '').split('\n').map(s => s.trim()).filter(n => n && n !== 'lo');
}

async function sampleNicAudits(ifaces: readonly string[]) {
  const audits = [];
  const coalesce = [];
  const drivers = [];
  const rss = [];
  for (const iface of ifaces.slice(0, 8)) {
    const featText = await cmd('ethtool', ['-k', iface], 4_000);
    const features = featText ? parseEthtoolFeatures(featText) : {};
    if (featText) audits.push({ iface, features, count: Object.keys(features).length });
    const cText = await cmd('ethtool', ['-c', iface], 3_000);
    if (cText) coalesce.push({ iface, ...parseEthtoolCoalesce(cText) });
    const iText = await cmd('ethtool', ['-i', iface], 3_000);
    if (iText) drivers.push({ iface, ...parseEthtoolDriver(iText) });
    const channels = await cmd('ethtool', ['-l', iface], 3_000);
    const rps = await readSys(`/sys/class/net/${iface}/queues/rx-0/rps_cpus`);
    rss.push({ iface, channels: channels?.split('\n').slice(0, 12) ?? null, rps_cpus: rps });
  }
  return { audits, coalesce, drivers, rss };
}

async function sampleGroTimeouts(ifaces: readonly string[]) {
  const groTimeouts: Array<{ readonly iface: string; readonly gro_flush_timeout: string }> = [];
  for (const iface of ifaces.slice(0, 6)) {
    const t = await readSys(`/sys/class/net/${iface}/gro_flush_timeout`);
    if (t != null) groTimeouts.push({ iface, gro_flush_timeout: t });
  }
  return groTimeouts;
}

export async function collectNicOffloadIntelligence() {
  try {
    const ifaces = await listIfaces();
    const { audits, coalesce, drivers, rss } = await sampleNicAudits(ifaces);
    const tunnelsText = await cmd('ip', ['-d', 'tunnel', 'show'], 4_000)
      ?? await cmd('ip', ['link', 'show', 'type', 'vxlan'], 4_000);
    const tunnels = (tunnelsText ?? '').split('\n').filter(l => /vxlan|gre|ipip|vti|wireguard/i.test(l));
    const firstFeat = audits[0]?.features ?? {};
    const tso = tsoTunnelRisk({ features: firstFeat, tunnels });
    const lro = lroVsGroAdvice(firstFeat);
    const groTimeouts = await sampleGroTimeouts(ifaces);
    const rdma = await cmd('rdma', ['dev', 'show'], 4_000)
      ?? await cmd('ibv_devinfo', [], 4_000);

    const features = {
      75: makeFeature(
        audits.length ? 'ok' : 'unavailable',
        { interfaces: audits.map(a => ({
          iface: a.iface,
          sample: Object.fromEntries(Object.entries(a.features).slice(0, 12)),
          featureCount: a.count,
        })) },
        audits.length
          ? `Offload audit: ${audits.length} NIC(s) via ethtool -k`
          : 'ethtool -k unavailable',
        [],
      ),
      76: makeFeature(
        tso.risk ? 'warning' : 'ok',
        tso,
        tso.message,
        tso.risk ? ['Disable TSO on tunnel underlay if seeing corruption'] : [],
      ),
      77: makeFeature(
        groTimeouts.length ? 'ok' : 'info',
        {
          timeouts: groTimeouts,
          latencyHint: 'lower timeout for latency-sensitive',
          throughputHint: 'higher timeout for bulk transfer',
        },
        groTimeouts.length
          ? `GRO flush timeout sampled on ${groTimeouts.length} iface(s)`
          : 'gro_flush_timeout sysfs not present on sampled NICs',
        [],
      ),
      78: makeFeature('ok', lro, lro.advice, []),
      79: makeFeature(
        rss.length ? 'ok' : 'info',
        { rss },
        `RSS/queue config sampled for ${rss.length} iface(s)`,
        ['Align rps_cpus/xps_cpus with NUMA locality for high PPS'],
      ),
      80: makeFeature(
        rdma ? 'ok' : 'info',
        { rdma: rdma?.slice(0, 600) ?? null },
        rdma ? 'RDMA/RoCE subsystem responded' : 'No rdma/ibv_devinfo output',
        [],
      ),
      81: makeFeature(
        drivers.length ? 'ok' : 'info',
        { drivers },
        drivers.length
          ? `NIC firmware: ${drivers.filter(d => d.firmware).length} with firmware-version`
          : 'No ethtool -i driver info',
        drivers.filter(d => !d.firmware).slice(0, 2).map(d => `Check firmware for ${d.iface}`),
      ),
      82: makeFeature(
        coalesce.length ? 'ok' : 'info',
        {
          coalesce,
          profiles: {
            financial: { 'rx-usecs': 0, 'tx-usecs': 0, adaptive: false },
            bulk: { 'rx-usecs': 50, 'tx-usecs': 50, adaptive: true },
          },
        },
        coalesce.length
          ? `Interrupt coalescing sampled on ${coalesce.length} NIC(s)`
          : 'ethtool -c unavailable',
        ['ethtool -C <iface> adaptive-rx on|off rx-usecs N'],
      ),
    };

    return {
      available: audits.length > 0 || drivers.length > 0,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
