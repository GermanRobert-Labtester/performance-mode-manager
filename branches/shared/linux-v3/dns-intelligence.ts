// DNS / resolver intelligence — features 39–48 (resolvectl, resolved.conf, hosts, dig).

import fs from 'fs/promises';
import { cmd, readSys, makeFeature, parseKeyValueFile, collectMerged } from './helpers.js';
import { parseResolvectlStatistics, DNS_CACHE_WARN_PCT } from '../monitoring/system-health-intelligence.js';
import type { FeatureStatus } from './helpers.js';

const RESOLVED_CONF = '/etc/systemd/resolved.conf';
const HOSTS_FILE = '/etc/hosts';

export function parseResolvedConf(text: unknown) {
  const kv = parseKeyValueFile(text ?? '', { sep: '=', comment: '#' });
  return {
    dns: kv.DNS ?? null,
    fallbackDns: kv.FallbackDNS ?? null,
    domains: kv.Domains ?? null,
    dnssec: kv.DNSSEC ?? 'no',
    dnsOverTls: kv.DNSOverTLS ?? 'no',
    multicastDns: kv.MulticastDNS ?? null,
    llmnr: kv.LLMNR ?? null,
    cache: kv.Cache ?? null,
    dnsStubListener: kv.DNSStubListener ?? null,
    readEtcHosts: kv.ReadEtcHosts ?? 'yes',
  };
}

export function parseResolvectlStatus(text: unknown) {
  const raw = String(text ?? '');
  const globalDns = [...raw.matchAll(/^\s*DNS Servers?:\s*(.+)$/gim)].map(m => (m[1] ?? '').trim());
  const linkBlocks = raw.split(/\n(?=\d+:\s)/).slice(1);
  const links = linkBlocks.map(block => {
    const name = /^\d+:\s*(\S+)/.exec(block.trim())?.[1] ?? 'unknown';
    const dns = [...block.matchAll(/^\s*DNS Servers?:\s*(.+)$/gim)].map(m => (m[1] ?? '').trim());
    const domains = [...block.matchAll(/^\s*DNS Domain:\s*(.+)$/gim)].map(m => (m[1] ?? '').trim());
    const llmnr = /LLMNR setting:\s*(\S+)/i.exec(block)?.[1] ?? null;
    const mdns = /MulticastDNS setting:\s*(\S+)/i.exec(block)?.[1] ?? null;
    return { name, dns, domains, llmnr, mdns };
  });
  const stub = /Stub Resolver.*:\s*(yes|no|active|inactive)/i.exec(raw)?.[1] ?? null;
  const fallback = /Fallback DNS Servers?:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null;
  return { globalDns, links, stub, fallback, rawPreview: raw.slice(0, 500) };
}

export function parseHostsOverrides(text: unknown) {
  const overrides: Array<{ ip: string; names: string[]; raw: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 2) continue;
    const ip = cols[0];
    if (!ip) continue;
    const names = cols.slice(1);
    overrides.push({ ip, names, raw: trimmed });
  }
  return overrides;
}

export function parseDigLatency(text: unknown) {
  const m = /Query time:\s*(\d+)\s*msec/i.exec(String(text ?? ''));
  const status = /status:\s*(\S+)/i.exec(String(text ?? ''))?.[1] ?? null;
  return {
    latencyMs: m ? Number.parseInt(m[1], 10) : null,
    status,
    ok: status === 'NOERROR' && m != null,
  };
}

export function scoreDnsLatency(latencyMs: unknown): { readonly grade: string; readonly status: FeatureStatus } {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs)) return { grade: 'unknown', status: 'info' };
  if (latencyMs <= 20) return { grade: 'A', status: 'ok' };
  if (latencyMs <= 50) return { grade: 'B', status: 'ok' };
  if (latencyMs <= 100) return { grade: 'C', status: 'warning' };
  return { grade: 'D', status: 'warning' };
}

export async function inspectResolvectlStatus() {
  const status = await cmd('resolvectl', ['status'], 12_000);
  const parsed = parseResolvectlStatus(status ?? '');
  const available = status != null;
  return {
    available,
    features: {
      39: makeFeature(
        available ? 'ok' : 'unavailable',
        parsed,
        available
          ? `resolvectl: ${parsed.links.length} link(s), ${parsed.globalDns.length} global DNS server(s)`
          : 'resolvectl not available',
        !available ? ['Install systemd-resolved or use unbound/dnsmasq diagnostics separately'] : [],
      ),
      45: makeFeature(
        available ? 'info' : 'unavailable',
        { stub: parsed.stub },
        parsed.stub ? `Stub listener: ${parsed.stub}` : 'Stub resolver state unknown',
        parsed.stub && /no|inactive/i.test(parsed.stub)
          ? ['Port 53 may be owned by another resolver — check ss -lunp']
          : [],
      ),
      46: makeFeature(
        parsed.fallback ? 'info' : 'ok',
        { fallback: parsed.fallback },
        parsed.fallback ? `Fallback DNS: ${parsed.fallback}` : 'No fallback DNS configured',
        [],
      ),
      47: makeFeature(
        parsed.links.some(l => l.domains.length) ? 'ok' : 'info',
        { links: parsed.links.filter(l => l.domains.length).slice(0, 8) },
        `${parsed.links.filter(l => l.domains.length).length} link(s) with DNS search domains`,
        [],
      ),
    },
  };
}

export async function inspectResolvedConf() {
  const text = await readSys(RESOLVED_CONF);
  const conf = parseResolvedConf(text ?? '');
  const available = text != null;
  return {
    available,
    features: {
      40: makeFeature(
        available ? 'ok' : 'unavailable',
        conf,
        available ? 'parsed /etc/systemd/resolved.conf' : 'resolved.conf not readable',
        [],
      ),
      43: makeFeature(
        available ? (/yes|true/i.test(conf.dnssec) ? 'ok' : 'info') : 'unavailable',
        { dnssec: conf.dnssec },
        `DNSSEC mode: ${conf.dnssec}`,
        !/yes|true/i.test(conf.dnssec ?? '') ? ['Enable DNSSEC=yes after validating upstream support'] : [],
      ),
      44: makeFeature(
        available ? 'info' : 'unavailable',
        { llmnr: conf.llmnr, multicastDns: conf.multicastDns },
        `LLMNR=${conf.llmnr ?? 'default'} MulticastDNS=${conf.multicastDns ?? 'default'}`,
        [/yes|resolve/i.test(conf.llmnr ?? ''), /yes|resolve/i.test(conf.multicastDns ?? '')].some(Boolean)
          ? ['Multicast name services can leak hostnames on LAN — review for untrusted networks']
          : [],
      ),
    },
  };
}

export async function inspectDigLatency() {
  const dig = await cmd('dig', ['+time=2', '+tries=1', 'example.com'], 8000);
  const parsed = parseDigLatency(dig ?? '');
  const score = scoreDnsLatency(parsed.latencyMs);
  const available = dig != null;
  return {
    available,
    features: {
      41: makeFeature(
        available ? score.status : 'unavailable',
        { ...parsed, ...score },
        parsed.latencyMs != null
          ? `dig example.com: ${parsed.latencyMs}ms (grade ${score.grade})`
          : 'dig latency probe failed',
        score.status === 'warning' ? ['Check upstream DNS latency and resolved cache settings'] : [],
      ),
    },
  };
}

export async function inspectHostsOverrides() {
  let text = await readSys(HOSTS_FILE);
  if (text == null) {
    try { text = await fs.readFile(HOSTS_FILE, 'utf8'); } catch { /* ignore */ }
  }
  const overrides = parseHostsOverrides(text ?? '');
  const suspicious = overrides.filter(o =>
    /localhost|127\.0\.0\.1/.test(o.ip) && o.names.some(n => !/localhost|ip6-/i.test(n))
  );
  const available = text != null;
  return {
    available,
    features: {
      42: makeFeature(
        suspicious.length ? 'warning' : 'ok',
        { count: overrides.length, suspicious: suspicious.slice(0, 10), sample: overrides.slice(0, 8) },
        `${overrides.length} /etc/hosts entries; ${suspicious.length} localhost overrides`,
        suspicious.length ? ['Review localhost overrides — may hijack expected DNS resolution'] : [],
      ),
    },
  };
}

export async function inspectDnsCacheStats() {
  const statsRaw = await cmd('resolvectl', ['statistics'], 10_000);
  const stats = parseResolvectlStatistics(statsRaw ?? '');
  const available = statsRaw != null;
  const slow = stats.hitRatePct != null && stats.hitRatePct < DNS_CACHE_WARN_PCT;
  return {
    available,
    features: {
      48: makeFeature(
        available ? (slow ? 'warning' : 'ok') : 'unavailable',
        stats,
        stats.hitRatePct != null
          ? `DNS cache hit rate ${stats.hitRatePct.toFixed(1)}%`
          : 'resolvectl statistics captured',
        stats.suggestion ? [stats.suggestion] : [],
      ),
    },
  };
}

export async function collectDnsIntelligence() {
  return collectMerged(
    inspectResolvectlStatus,
    inspectResolvedConf,
    inspectDigLatency,
    inspectHostsOverrides,
    inspectDnsCacheStats,
  );
}
