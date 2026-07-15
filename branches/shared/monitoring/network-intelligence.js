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
});

export function parseSysctlValue(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number.parseInt(text, 10);
  return text;
}

export function parsePingRtt(text) {
  const match = /rtt min\/avg\/max\/mdev = [\d.]+\/([\d.]+)\//.exec(String(text ?? ''));
  return match ? Number.parseFloat(match[1]) : null;
}

export function parseIperf3Json(text) {
  try {
    const data = JSON.parse(String(text ?? ''));
    const bps = data?.end?.sum_received?.bits_per_second
      ?? data?.end?.sum_sent?.bits_per_second;
    if (!Number.isFinite(bps)) return null;
    return { bps, mbps: bps / 1e6 };
  } catch {
    return null;
  }
}

export function parseIwLink(text) {
  const signal = /signal:\s*(-?\d+)/.exec(String(text ?? ''));
  const bitrate = /tx bitrate:\s*([\d.]+)\s*([KMGT]?i?b\/s)/i.exec(String(text ?? ''));
  return {
    signalDbm: signal ? Number.parseInt(signal[1], 10) : null,
    txBitrate: bitrate ? `${bitrate[1]} ${bitrate[2]}` : null,
  };
}

export function parseProcWireless(text) {
  const lines = String(text ?? '').trim().split('\n').slice(2);
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4 || cols[0] === 'lo:') continue;
    const quality = Number.parseInt(cols[2], 10);
    const level = Number.parseInt(cols[3], 10);
    if (Number.isFinite(level)) {
      return { iface: cols[0].replace(/:$/, ''), quality, signalDbm: level };
    }
  }
  return null;
}

export function classifyDnsLatency(ms) {
  if (!Number.isFinite(ms)) return { level: 'unknown', slow: false };
  if (ms >= DNS_CRITICAL_MS) return { level: 'critical', slow: true };
  if (ms >= DNS_SLOW_MS) return { level: 'warning', slow: true };
  return { level: 'ok', slow: false };
}

export function rankDnsResolvers(results) {
  return (results ?? [])
    .filter(row => row && Number.isFinite(row.latencyMs))
    .sort((a, b) => a.latencyMs - b.latencyMs);
}

export function classifyNetworkBottleneck({
  wifiSignalDbm = null,
  dnsLatencyMs = null,
  gatewayRttMs = null,
  linkMbps = null,
  congestionControl = null,
}) {
  const hints = [];
  let primary = null;
  if (Number.isFinite(wifiSignalDbm) && wifiSignalDbm <= WIFI_WEAK_DBM) {
    primary = primary ?? 'wifi-signal';
    hints.push(`Wi-Fi signal is weak (${wifiSignalDbm} dBm) — throughput drops before TCP tuning helps.`);
  }
  if (classifyDnsLatency(dnsLatencyMs).slow) {
    primary = primary ?? 'dns';
    hints.push(`DNS lookups average ${dnsLatencyMs.toFixed(0)}ms — pages stall before the network stack matters.`);
  }
  if (Number.isFinite(gatewayRttMs) && gatewayRttMs > 80) {
    primary = primary ?? 'gateway-latency';
    hints.push(`Gateway RTT is ${gatewayRttMs.toFixed(1)}ms — check router/WAN path.`);
  }
  if (Number.isFinite(linkMbps) && linkMbps < 50) {
    primary = primary ?? 'link-throughput';
    hints.push(`Measured throughput is only ${linkMbps.toFixed(1)} Mb/s.`);
  }
  if (congestionControl === 'cubic' && Number.isFinite(gatewayRttMs) && gatewayRttMs > 40) {
    hints.push('Consider BBR for higher-latency links — cubic can under-utilize bandwidth.');
  }
  return { primary, hints };
}

export function recommendNetworkSysctl({
  linkMbps = 100,
  rttMs = 20,
  isWifi = false,
  current = {},
}) {
  const recommendations = [];
  const push = (key, value, reason) => {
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

export function buildSysctlDropIn(recommendations, filename = '99-performance-mode-manager.conf') {
  const lines = (recommendations ?? []).map(row => `${row.key} = ${row.value}`);
  if (lines.length === 0) return null;
  return {
    filename,
    content: `${lines.join('\n')}\n`,
    lines: recommendations,
  };
}

export function estimateLocalThroughput({ rxBytesDelta, txBytesDelta, intervalMs }) {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const bits = ((rxBytesDelta ?? 0) + (txBytesDelta ?? 0)) * 8;
  const bps = bits / (intervalMs / 1000);
  return { bps, mbps: bps / 1e6 };
}