// Network + storage parsers for intelligence dashboard.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { NetworkView, StorageView } from './gui-intelligence-parse.js';

function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate);
    return text ? [text] : [];
  });
}

function rows<T>(value: unknown, limit: number, parse: (value: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

function parseSysctlRow(candidate: unknown): { key: string; current: string; value: string } | null {
  if (!isJsonObject(candidate)) return null;
  const key = textValue(candidate.key, 120);
  const valueText = typeof candidate.value === 'string'
    ? candidate.value.slice(0, 64)
    : finiteNumberOrNull(candidate.value)?.toString() ?? null;
  if (!key || !valueText) return null;
  const current = typeof candidate.current === 'string'
    ? candidate.current.slice(0, 64)
    : finiteNumberOrNull(candidate.current)?.toString() ?? 'unset';
  return { key, current, value: valueText };
}

export function parseNetwork(value: unknown): NetworkView | null {
  if (!isJsonObject(value)) return null;
  const wifi = isJsonObject(value.wifi) ? value.wifi : null;
  const throughput = isJsonObject(value.throughput) ? value.throughput : {};
  const observed = isJsonObject(throughput.observed) ? throughput.observed : {};
  const iperf = isJsonObject(throughput.iperfLoopback) ? throughput.iperfLoopback : {};
  const dns = isJsonObject(value.dns) ? value.dns : {};
  const bottleneck = isJsonObject(value.bottleneck) ? value.bottleneck : {};
  const dropIn = isJsonObject(value.sysctlDropIn) ? value.sysctlDropIn : {};
  return {
    gateway: textValue(value.gateway, 200) ?? '—',
    gatewayRttMs: finiteNumberOrNull(value.gatewayRttMs),
    wifi: wifi ? {
      iface: textValue(wifi.iface, 120) ?? 'wlan',
      signalDbm: finiteNumberOrNull(wifi.signalDbm),
      txBitrate: textValue(wifi.txBitrate, 120) ?? '',
    } : null,
    throughputMbps: finiteNumberOrNull(observed.mbps) ?? finiteNumberOrNull(iperf.mbps),
    dns: rows(dns.ranked, 32, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const label = textValue(candidate.label, 200);
      return label ? { label, ok: candidate.ok === true, latencyMs: finiteNumberOrNull(candidate.latencyMs) } : null;
    }),
    bottleneckHints: stringList(bottleneck.hints, 32),
    sysctlRecommendations: rows(value.sysctlRecommendations, 12, parseSysctlRow),
    sysctlDropInFilename: textValue(dropIn.filename, 500) ?? '',
  };
}

export function parseStorage(value: unknown): StorageView | null {
  if (!isJsonObject(value)) return null;
  const fstrim = isJsonObject(value.fstrim) ? value.fstrim : null;
  const fragmentation = isJsonObject(value.fragmentation) ? value.fragmentation : null;
  return {
    devices: rows(value.devices, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 120);
      if (!name) return null;
      const recommendation = isJsonObject(candidate.recommendation) ? candidate.recommendation : {};
      return {
        name,
        deviceClass: textValue(candidate.deviceClass, 120) ?? '',
        scheduler: textValue(candidate.scheduler, 120) ?? '—',
        needsChange: candidate.needsChange === true,
        recommendation: {
          suggested: textValue(recommendation.suggested, 120) ?? '',
          reason: textValue(recommendation.reason) ?? '',
        },
      };
    }),
    fstrim: fstrim ? { healthy: fstrim.healthy === true } : null,
    ioLatency: rows(value.ioLatency, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const device = textValue(candidate.device, 120);
      return device ? {
        device,
        utilPercent: finiteNumberOrNull(candidate.utilPercent),
        avgReadLatencyMs: finiteNumberOrNull(candidate.avgReadLatencyMs),
        avgWriteLatencyMs: finiteNumberOrNull(candidate.avgWriteLatencyMs),
        avgQueueLatencyMs: finiteNumberOrNull(candidate.avgQueueLatencyMs),
      } : null;
    }),
    fragmentation: fragmentation && textValue(fragmentation.path, 1000) ? {
      path: textValue(fragmentation.path, 1000) ?? '',
      extentCount: finiteNumberOrNull(fragmentation.extentCount),
      fragmentedPercent: finiteNumberOrNull(fragmentation.fragmentedPercent),
    } : null,
  };
}
