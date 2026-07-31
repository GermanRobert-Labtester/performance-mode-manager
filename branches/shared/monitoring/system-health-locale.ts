// Locale, DNS, flatpak, timer, and MOTD helpers.

import { KERNEL_MESSAGE_PATTERNS } from './system-health-intelligence.js';

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function parseLocalectlStatus(text: unknown) {
  const raw = String(text ?? '');
  return {
    systemLocale: /System Locale:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null,
    lang: /LANG=(\S+)/i.exec(raw)?.[1] ?? null,
    keymap: /VC Keymap:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null,
  };
}

export function parseTimedatectlStatus(text: unknown) {
  const raw = String(text ?? '');
  const ntp = /NTP service:\s*(\w+)/i.exec(raw)?.[1]?.trim() ?? null;
  const sync = /System clock synchronized:\s*(\w+)/i.exec(raw)?.[1]?.trim() ?? null;
  const timezone = /Time zone:\s*(\S+)/i.exec(raw)?.[1] ?? null;
  const issues: string[] = [];
  if (ntp && !/active|yes/i.test(ntp)) issues.push('NTP service inactive — enable systemd-timesyncd or chrony.');
  if (sync && !/yes/i.test(sync)) issues.push('Clock not synchronized.');
  return { ntp, synchronized: sync, timezone, issues };
}

export function parseResolvedConf(text: unknown) {
  const raw = String(text ?? '');
  const pick = (key: string): string | null => {
    const m = new RegExp(`^\\s*#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  const dns = (pick('DNS') ?? '').split(/\s+/).filter(Boolean);
  const dot = pick('DNSOverTLS') ?? 'no';
  return { dns, dnsOverTls: dot, dnsSec: pick('DNSSEC') };
}

export function recommendDnsOverTls(provider: string = 'cloudflare') {
  const providers = {
    cloudflare: { dns: '1.1.1.1#cloudflare-dns.com', dot: 'yes' },
    quad9: { dns: '9.9.9.9#dns.quad9.net', dot: 'yes' },
    google: { dns: '8.8.8.8#dns.google', dot: 'opportunistic' },
  };
  if (provider === 'quad9' || provider === 'google') return providers[provider];
  return providers.cloudflare;
}

export function parseFlatpakOverrides(text: unknown) {
  const perms: Array<{ type: 'filesystem' | 'socket'; value: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const fs = /--filesystem=(\S+)/.exec(line);
    if (fs) perms.push({ type: 'filesystem', value: fs[1] });
    const socket = /--socket=(\S+)/.exec(line);
    if (socket) perms.push({ type: 'socket', value: socket[1] });
  }
  return perms;
}

export function analyzeCacheDirectory(name: string, bytes: number, mtimeMs: number | null, thresholdDays = 30) {
  const ageDays = mtimeMs ? (Date.now() - mtimeMs) / (86400 * 1000) : null;
  const large = bytes > 200 * 1024 * 1024;
  const stale = ageDays != null && ageDays > thresholdDays;
  return { name, bytes, ageDays, large, stale, reclaimable: large || stale };
}

export interface TimerGanttInput {
  readonly unit?: string;
  readonly name?: string;
  readonly next?: string | null;
  readonly nextElapse?: string | null;
  readonly last?: string | null;
  readonly activates?: string | null;
  readonly nextElapseUtc?: number | null;
}

export function buildTimerGanttSlots(timers: readonly TimerGanttInput[] = [], hours = 24) {
  const now = Date.now();
  const end = now + hours * 3600 * 1000;
  return timers.slice(0, 40).map(timer => ({
    unit: timer.unit ?? timer.name,
    next: timer.next ?? timer.nextElapse,
    last: timer.last,
    activatable: timer.activates ?? timer.unit,
    // Approximate slot for visualization when exact calendar parse unavailable
    slotPct: timer.nextElapseUtc
      ? Math.min(100, Math.max(0, ((timer.nextElapseUtc - now) / (end - now)) * 100))
      : null,
  }));
}

export function analyzeServiceRestartPolicy(unit: string, props: {
  readonly Restart?: string;
  readonly RestartSec?: string;
  readonly StartLimitBurst?: string;
} = {}) {
  const restart = props.Restart ?? 'no';
  const burst = Number.parseInt(props.StartLimitBurst ?? '', 10);
  const critical = /pipewire|sddm|gdm|display-manager|NetworkManager|systemd-logind|kwin/i.test(unit);
  const issues: string[] = [];
  if (critical && restart === 'no') issues.push('Critical desktop service has no Restart= policy.');
  if (restart === 'always' && !Number.isFinite(burst)) issues.push('Restart=always without StartLimitBurst risks tight restart loops.');
  let recommendation = null;
  if (critical && restart === 'no') {
    recommendation = { Restart: 'on-failure', RestartSec: '2s', StartLimitBurst: '5' };
  }
  return { unit, restart, restartSec: props.RestartSec ?? null, startLimitBurst: burst, critical, issues, recommendation };
}

export function categorizeKernelMessages(lines: readonly unknown[] = []) {
  return lines.map(line => {
    const text = String(line);
    const priority = /^\w+\s+\d+\s+[\d:.]+\s+\S+\s+kernel:\s*(.*)/i.exec(text)?.[1] ?? text;
    const match = KERNEL_MESSAGE_PATTERNS.find(p => p.pattern.test(priority));
    return {
      line: text.slice(0, 240),
      priority: /warn|err|crit|alert|emerg/i.test(text) ? 'warning' : 'info',
      match: match ?? null,
    };
  });
}

export function detectDeepMetricsTooling({ bpftrace, bcc, perf, kpatch }: {
  bpftrace?: unknown;
  bcc?: unknown;
  perf?: unknown;
  kpatch?: unknown;
} = {}) {
  return {
    bpftrace: !!bpftrace,
    bcc: !!bcc,
    perf: !!perf,
    kpatch: !!kpatch,
    note: 'BPF/perf launch profiling requires bpfcc-tools or bpftrace plus root — advisory only in this build.',
  };
}

export interface MotdHealthSnapshot {
  readonly psiLine?: string | null;
  readonly journal?: { readonly human?: string | null } | null;
  readonly dns?: { readonly hitRatePct?: number | null } | null;
  readonly smart?: { readonly devices?: readonly { readonly level?: string }[] } | null;
  readonly alerts?: readonly string[] | null;
}

export function buildMotdHealthScript(snapshot: MotdHealthSnapshot | null | undefined): string {
  const lines = [
    '#!/bin/sh',
    '# Generated by Performance Mode Manager — system health MOTD',
  ];
  const shellQuote = (value: unknown): string => `'${String(value ?? '').replace(/'/g, "'\"'\"'")}'`;
  const addLine = (value: unknown): void => { lines.push(`printf '%s\\n' ${shellQuote(value)}`); };
  addLine('── System Health ──');
  if (snapshot?.psiLine) addLine(snapshot.psiLine);
  if (snapshot?.journal?.human) addLine(`Journal: ${snapshot.journal.human}`);
  if (snapshot?.dns?.hitRatePct != null) {
    addLine(`DNS cache hit rate: ${snapshot.dns.hitRatePct.toFixed(1)}%`);
  }
  if (snapshot?.smart?.devices?.length) {
    const worn = snapshot.smart.devices.filter(d => d.level === 'warning').length;
    if (worn) addLine(`Disk health warnings: ${worn}`);
  }
  if (snapshot?.alerts?.length) {
    for (const a of snapshot.alerts.slice(0, 5)) addLine(`⚠ ${a}`);
  } else {
    addLine('No active health alerts.');
  }
  return lines.join('\n') + '\n';
}
