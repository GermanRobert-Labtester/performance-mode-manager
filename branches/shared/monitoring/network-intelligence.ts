// Pure network diagnostics, DNS probes, sysctl recommendations.

export const DNS_SLOW_MS = 150;
export const DNS_CRITICAL_MS = 500;
export const WIFI_WEAK_DBM = -70;

export const NETWORK_SYSCTL_DEFAULTS = Object.freeze({
  'net.core.rmem_max': 212992,
  'net.core.wmem_max': 212992,
  'net.ipv4.tcp_rmem': '4096 87380 6291456',
  'net.ipv4.tcp_wmem': '4096 65536 4194304',
  'net.ipv4.tcp_congestion_control': 'cubic',
  'net.core.somaxconn': 4096,
  'net.ipv4.tcp_fastopen': 3,
} as const);

export interface DnsResolverResult {
  latencyMs: number;
}

export interface NetworkSysctlRecommendation {
  key: string;
  value: string | number;
  current: unknown;
  reason: string;
}

export function parseSysctlValue(raw: unknown): string | number | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number.parseInt(text, 10);
  return text;
}

export function parsePingRtt(text: unknown): number | null {
  const match = /rtt min\/avg\/max\/mdev = [\d.]+\/([\d.]+)\//.exec(String(text ?? ''));
  return match ? Number.parseFloat(match[1]) : null;
}

function nestedProperty(value: unknown, keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

export function parseIperf3Json(text: unknown) {
  try {
    const data: unknown = JSON.parse(String(text ?? ''));
    const bps = nestedProperty(data, ['end', 'sum_received', 'bits_per_second'])
      ?? nestedProperty(data, ['end', 'sum_sent', 'bits_per_second']);
    if (typeof bps !== 'number' || !Number.isFinite(bps)) return null;
    return { bps, mbps: bps / 1e6 };
  } catch {
    return null;
  }
}

export function parseIwLink(text: unknown) {
  const signal = /signal:\s*(-?\d+)/.exec(String(text ?? ''));
  const bitrate = /tx bitrate:\s*([\d.]+)\s*([KMGT]?i?b\/s)/i.exec(String(text ?? ''));
  return {
    signalDbm: signal ? Number.parseInt(signal[1], 10) : null,
    txBitrate: bitrate ? `${bitrate[1]} ${bitrate[2]}` : null,
  };
}

export function parseProcWireless(text: unknown) {
  const lines = String(text ?? '').trim().split('\n').slice(2);
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4 || cols[0] === 'lo:') continue;
    const iface = cols[0];
    const qualityText = cols[2];
    const levelText = cols[3];
    if (!iface || !qualityText || !levelText) continue;
    const quality = Number.parseInt(qualityText, 10);
    const level = Number.parseInt(levelText, 10);
    if (Number.isFinite(level)) {
      return { iface: iface.replace(/:$/, ''), quality, signalDbm: level };
    }
  }
  return null;
}

export function classifyDnsLatency(ms: unknown) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return { level: 'unknown', slow: false };
  if (ms >= DNS_CRITICAL_MS) return { level: 'critical', slow: true };
  if (ms >= DNS_SLOW_MS) return { level: 'warning', slow: true };
  return { level: 'ok', slow: false };
}

export function rankDnsResolvers<T extends DnsResolverResult>(results: readonly T[] = []): T[] {
  return [...results]
    .filter(row => Number.isFinite(row.latencyMs))
    .sort((a, b) => a.latencyMs - b.latencyMs);
}

export function classifyNetworkBottleneck({
  wifiSignalDbm = null,
  dnsLatencyMs = null,
  gatewayRttMs = null,
  linkMbps = null,
  congestionControl = null,
}: {
  wifiSignalDbm?: number | null;
  dnsLatencyMs?: number | null;
  gatewayRttMs?: number | null;
  linkMbps?: number | null;
  congestionControl?: string | null;
} = {}) {
  const hints: string[] = [];
  let primary: 'wifi-signal' | 'dns' | 'gateway-latency' | 'link-throughput' | null = null;
  if (typeof wifiSignalDbm === 'number' && Number.isFinite(wifiSignalDbm) && wifiSignalDbm <= WIFI_WEAK_DBM) {
    primary = primary ?? 'wifi-signal';
    hints.push(`Wi-Fi signal is weak (${wifiSignalDbm} dBm) — throughput drops before TCP tuning helps.`);
  }
  if (typeof dnsLatencyMs === 'number' && classifyDnsLatency(dnsLatencyMs).slow) {
    primary = primary ?? 'dns';
    hints.push(`DNS lookups average ${dnsLatencyMs.toFixed(0)}ms — pages stall before the network stack matters.`);
  }
  if (typeof gatewayRttMs === 'number' && Number.isFinite(gatewayRttMs) && gatewayRttMs > 80) {
    primary = primary ?? 'gateway-latency';
    hints.push(`Gateway RTT is ${gatewayRttMs.toFixed(1)}ms — check router/WAN path.`);
  }
  if (typeof linkMbps === 'number' && Number.isFinite(linkMbps) && linkMbps < 50) {
    primary = primary ?? 'link-throughput';
    hints.push(`Measured throughput is only ${linkMbps.toFixed(1)} Mb/s.`);
  }
  if (congestionControl === 'cubic' && typeof gatewayRttMs === 'number'
    && Number.isFinite(gatewayRttMs) && gatewayRttMs > 40) {
    hints.push('Consider BBR for higher-latency links — cubic can under-utilize bandwidth.');
  }
  return { primary, hints };
}

export function recommendNetworkSysctl({
  linkMbps = 100,
  rttMs = 20,
  isWifi = false,
  current = {},
}: {
  linkMbps?: number;
  rttMs?: number;
  isWifi?: boolean;
  current?: Readonly<Record<string, unknown>>;
} = {}) {
  const recommendations: NetworkSysctlRecommendation[] = [];
  const push = (key: string, value: string | number, reason: string) => {
    const cur = current[key];
    if (cur === value || String(cur) === String(value)) return;
    recommendations.push({ key, value, current: cur ?? null, reason });
  };

  const scale = linkMbps >= 500 ? 2 : linkMbps >= 100 ? 1.5 : 1;
  push(
    'net.core.rmem_max',
    Math.round(212992 * scale),
    'Raises the socket receive buffer ceiling for high-throughput downloads.',
  );
  push(
    'net.core.wmem_max',
    Math.round(212992 * scale),
    'Raises the socket send buffer ceiling for uploads.',
  );
  if (!isWifi && rttMs >= 30) {
    push('net.ipv4.tcp_congestion_control', 'bbr', 'BBR often improves throughput on higher-latency wired links.');
  }
  if (isWifi) {
    push('net.ipv4.tcp_fastopen', 3, 'TCP fast open reduces setup latency on lossy Wi-Fi.');
  }
  push(
    'net.core.somaxconn',
    4096,
    'Increases the listen backlog for busy local services.',
  );
  return recommendations;
}

export function buildSysctlDropIn(
  recommendations: readonly NetworkSysctlRecommendation[] = [],
  filename = '99-performance-mode-manager.conf',
) {
  const safeRecommendations = recommendations.filter((row) => (
    /^[\w.-]+$/.test(row.key) && !String(row.value).includes('\n')
  ));
  const lines = safeRecommendations.map(row => `${row.key} = ${row.value}`);
  if (lines.length === 0) return null;
  const safeFilename = /^[\w.-]+\.conf$/.test(filename)
    ? filename
    : '99-performance-mode-manager.conf';
  return {
    filename: safeFilename,
    content: `${lines.join('\n')}\n`,
    lines: safeRecommendations,
  };
}

export function estimateLocalThroughput({
  rxBytesDelta,
  txBytesDelta,
  intervalMs,
}: { rxBytesDelta?: number; txBytesDelta?: number; intervalMs: number }) {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const bits = ((rxBytesDelta ?? 0) + (txBytesDelta ?? 0)) * 8;
  const bps = bits / (intervalMs / 1000);
  return { bps, mbps: bps / 1e6 };
}
