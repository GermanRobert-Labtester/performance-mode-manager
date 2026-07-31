// Network intelligence + aggregate snapshot.
import { SystemIntelligenceStorageThermal } from './system-intelligence-storage-thermal.js';
import {
  isRecord,
  normalizeMonitorStats,
  normalizeCpuDetails,
  normalizeBatteryDetails,
  readSys,
  commandOutput,
  DNS_RESOLVERS,
  DNS_PROBE_HOST,
  HISTORY_DIR,
  type DnsResolverDefinition,
  type NetworkTotals,
} from './system-intelligence-memory-boot.js';
import {
  normalizeThermalHistory,
  type ThermalSample,
} from './cpu-thermal-intelligence.js';
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import dns from 'dns/promises';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  parseSysctlValue,
  parsePingRtt,
  parseIperf3Json,
  parseIwLink,
  parseProcWireless,
  classifyDnsLatency,
  rankDnsResolvers,
  classifyNetworkBottleneck,
  recommendNetworkSysctl,
  buildSysctlDropIn,
  estimateLocalThroughput,
  NETWORK_SYSCTL_DEFAULTS,
} from './network-intelligence.js';

export class SystemIntelligenceOps extends SystemIntelligenceStorageThermal {
  async probeDnsResolver({ id, label, servers }: DnsResolverDefinition) {
    const resolver = new dns.Resolver();
    if (Array.isArray(servers) && servers.length > 0) resolver.setServers(servers);
    const started = performance.now();
    try {
      await resolver.resolve4(DNS_PROBE_HOST);
      return { id, label, servers, hostname: DNS_PROBE_HOST, latencyMs: performance.now() - started, ok: true as const };
    } catch (error) {
      return {
        id,
        label,
        servers,
        hostname: DNS_PROBE_HOST,
        latencyMs: null,
        ok: false as const,
        error: isRecord(error) && (typeof error.code === 'string' || typeof error.message === 'string')
          ? String(error.code ?? error.message)
          : 'lookup failed',
      };
    }
  }
  async readNetworkSysctl() {
    const current: Record<string, ReturnType<typeof parseSysctlValue> | null> = {};
    for (const key of Object.keys(NETWORK_SYSCTL_DEFAULTS)) {
      const procPath = `/proc/sys/${key.replaceAll('.', '/')}`;
      try {
        current[key] = parseSysctlValue(await readSys(procPath));
      } catch {
        current[key] = null;
      }
    }
    return current;
  }
  async readDefaultGateway() {
    try {
      const route = await commandOutput('ip', ['route', 'show', 'default']);
      const match = /default via ([\d.]+)/.exec(route);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }
  async sampleNetworkThroughput(intervalMs: number = 1000) {
    let stats = '';
    try {
      stats = await readSys('/proc/net/dev');
    } catch {
      return null;
    }
    const parseTotals = (text: string): NetworkTotals => {
      let rx = 0;
      let tx = 0;
      for (const line of text.split('\n').slice(2)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 10 || cols[0] === 'lo:') continue;
        rx += Number.parseInt(cols[1], 10) || 0;
        tx += Number.parseInt(cols[9], 10) || 0;
      }
      return { rx, tx };
    };
    const hasBaseline = this.netStatsPrev && this.netStatsPrevAt > 0;
    if (!hasBaseline) {
      this.netStatsPrev = parseTotals(stats);
      this.netStatsPrevAt = Date.now();
      await new Promise(resolve => setTimeout(resolve, Math.min(Math.max(intervalMs, 250), 3000)));
      try {
        stats = await readSys('/proc/net/dev');
      } catch {
        return null;
      }
    }
    const current = parseTotals(stats);
    const previous = this.netStatsPrev ?? current;
    const elapsed = hasBaseline ? Date.now() - this.netStatsPrevAt : intervalMs;
    const estimate = estimateLocalThroughput({
      rxBytesDelta: current.rx - previous.rx,
      txBytesDelta: current.tx - previous.tx,
      intervalMs: elapsed,
    });
    this.netStatsPrev = current;
    this.netStatsPrevAt = Date.now();
    return estimate;
  }
  async getNetworkIntelligence() {
    const timestamp = Date.now();
    const gateway = await this.readDefaultGateway();
    const [sysctl, dnsResults, throughput] = await Promise.all([
      this.readNetworkSysctl(),
      Promise.all(DNS_RESOLVERS.map(entry => this.probeDnsResolver(entry))),
      this.sampleNetworkThroughput(1000),
    ]);

    let gatewayRttMs = null;
    if (gateway && await commandAvailable('ping')) {
      try {
        gatewayRttMs = parsePingRtt(await commandOutput('ping', ['-c', '3', '-W', '1', gateway]));
      } catch {
        // Gateway may not answer ping.
      }
    }

    let wifi = null;
    let iperf = null;
    if (await commandAvailable('iw')) {
      try {
        const links = await commandOutput('iw', ['dev']);
        const iface = (links.match(/Interface\s+(\w+)/) || [])[1];
        if (iface) {
          wifi = { iface, ...parseIwLink(await commandOutput('iw', ['dev', iface, 'link'])) };
        }
      } catch {
        // Wi-Fi details optional.
      }
    }
    if (!wifi) {
      try {
        wifi = parseProcWireless(await readSys('/proc/net/wireless'));
      } catch {
        // No wireless stats.
      }
    }

    if (await commandAvailable('iperf3')) {
      try {
        iperf = parseIperf3Json(await commandOutput('iperf3', ['-c', '127.0.0.1', '-t', '1', '-J']));
      } catch {
        // Loopback iperf server usually isn't running.
      }
    }

    const rankedDns = rankDnsResolvers(dnsResults.filter((result): result is typeof result & { latencyMs: number } => result.latencyMs != null));
    const fastestDns = rankedDns[0] ?? null;
    const bottleneck = classifyNetworkBottleneck({
      wifiSignalDbm: wifi?.signalDbm ?? null,
      dnsLatencyMs: fastestDns?.latencyMs ?? null,
      gatewayRttMs,
      linkMbps: iperf?.mbps ?? throughput?.mbps ?? null,
      congestionControl: typeof sysctl['net.ipv4.tcp_congestion_control'] === 'string'
        ? sysctl['net.ipv4.tcp_congestion_control']
        : null,
    });
    const sysctlRecs = recommendNetworkSysctl({
      linkMbps: iperf?.mbps ?? throughput?.mbps ?? 100,
      rttMs: gatewayRttMs ?? 20,
      isWifi: !!wifi,
      current: sysctl,
    });
    const dropIn = buildSysctlDropIn(sysctlRecs);

    return {
      timestamp,
      gateway,
      gatewayRttMs,
      wifi,
      sysctl,
      dns: {
        probes: dnsResults,
        fastest: fastestDns,
        classification: classifyDnsLatency(fastestDns?.latencyMs),
        ranked: rankedDns,
      },
      throughput: {
        observed: throughput,
        iperfLoopback: iperf,
      },
      bottleneck,
      sysctlRecommendations: sysctlRecs,
      sysctlDropIn: dropIn,
    };
  }
  async getSystemIntelligence(options: { readonly profileKey?: string | null; readonly recordSnapshot?: boolean } = {}) {
    const profileKey = options.profileKey ?? null;
    const [memory, boot, storage, cpuThermal, network] = await Promise.all([
      this.getMemoryIntelligence(),
      this.getBootIntelligence(options),
      this.getStorageIntelligence(),
      this.getCpuThermalIntelligence({ recordHistory: options.recordSnapshot !== false, profileKey }),
      this.getNetworkIntelligence(),
    ]);
    return { timestamp: Date.now(), memory, boot, storage, cpuThermal, network };
  }
  override async loadThermalHistory(): Promise<ThermalSample[]> {
    try {
      const raw = await fs.readFile(this.thermalHistoryFile, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      return normalizeThermalHistory(isRecord(parsed) ? parsed.samples : []);
    } catch {
      return [];
    }
  }
  override async saveThermalHistory(samples: readonly ThermalSample[]): Promise<ThermalSample[]> {
    await fs.mkdir(HISTORY_DIR, { recursive: true });
    await fs.writeFile(this.thermalHistoryFile, JSON.stringify({ samples }, null, 2));
    return [...samples];
  }

}
