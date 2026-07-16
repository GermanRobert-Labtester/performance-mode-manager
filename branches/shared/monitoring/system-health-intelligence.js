// Parsers for DNS cache, journal, USB, coredumps, SMART, packages, cron, env, locale, timers, dmesg.

export const DNS_CACHE_WARN_PCT = 50;
export const JOURNAL_WARN_BYTES = 500 * 1024 * 1024;
export const JOURNAL_CRIT_BYTES = 2 * 1024 * 1024 * 1024;

export const KERNEL_MESSAGE_PATTERNS = Object.freeze([
  { pattern: /i2c_designware.*timed out/i, id: 'i2c-timeout', fix: 'Touchpad/i2c timeout — try i8042.nopnp or blacklist conflicting driver.' },
  { pattern: /amdgpu.*DMCUB/i, id: 'amdgpu-dmcub', fix: 'AMDGPU DMCUB firmware issue — update linux-firmware and amdgpu blobs.' },
  { pattern: /Bluetooth.*USB disconnect/i, id: 'bt-usb', fix: 'USB autosuspend may be disconnecting BT dongle — disable autosuspend for device.' },
  { pattern: /NVRM.*Xid/i, id: 'nvidia-xid', fix: 'NVIDIA Xid error — check nvidia-smi and driver/firmware versions.' },
  { pattern: /Out of memory/i, id: 'oom', fix: 'OOM killer invoked — review memory pressure and swap/zram tuning.' },
]);

export function parseResolvectlStatistics(text) {
  const raw = String(text ?? '');
  const hits = Number.parseInt(/Cache Hits:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const misses = Number.parseInt(/Cache Misses:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const cacheSize = Number.parseInt(/Current Cache Size:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const hitRatePct = Number.parseFloat(/Cache Hit Rate:\s*([\d.]+)%/i.exec(raw)?.[1] ?? '');
  const total = (Number.isFinite(hits) ? hits : 0) + (Number.isFinite(misses) ? misses : 0);
  const computedHitRate = Number.isFinite(hitRatePct)
    ? hitRatePct
    : total > 0 ? (hits / total) * 100 : null;
  const dnsServers = [...raw.matchAll(/^DNS Servers:\s*(.+)$/gim)].map(m => m[1].trim());
  const upstreamCount = dnsServers.length
    || (raw.match(/DNS Server[s]?:/gi) ?? []).length
    || Number.parseInt(/DNS Servers:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10)
    || 0;
  const multiUpstream = upstreamCount > 1 || dnsServers.length > 1;
  const slow = Number.isFinite(computedHitRate) && computedHitRate < DNS_CACHE_WARN_PCT;
  return {
    hits: Number.isFinite(hits) ? hits : null,
    misses: Number.isFinite(misses) ? misses : null,
    cacheSize: Number.isFinite(cacheSize) ? cacheSize : null,
    hitRatePct: computedHitRate,
    upstreamCount: dnsServers.length || upstreamCount,
    multiUpstream,
    slow,
    suggestion: multiUpstream
      ? 'Multiple upstream DNS servers cause cache flushes — prefer a single resolver (e.g. 1.1.1.1 or your router).'
      : slow ? 'Low DNS cache hit rate — check upstream DNS latency and resolved.conf.' : null,
  };
}

export function parseJournalDiskUsage(text) {
  const match = /take up\s+([\d.]+)\s*([KMGT])?B?/i.exec(String(text ?? ''));
  if (!match) return { bytes: null, human: null };
  const value = Number.parseFloat(match[1]);
  const unit = (match[2] ?? 'B').toUpperCase();
  const mult = unit === 'K' ? 1024
    : unit === 'M' ? 1024 ** 2
      : unit === 'G' ? 1024 ** 3
        : unit === 'T' ? 1024 ** 4
          : 1;
  const bytes = value * mult;
  const level = bytes >= JOURNAL_CRIT_BYTES ? 'critical'
    : bytes >= JOURNAL_WARN_BYTES ? 'warning' : 'healthy';
  return { bytes, human: `${match[1]}${match[2] ?? 'B'}`, level };
}

export function parseJournaldConf(text) {
  const raw = String(text ?? '');
  const pick = key => {
    const m = new RegExp(`^${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  return {
    systemMaxUse: pick('SystemMaxUse'),
    systemKeepFree: pick('SystemKeepFree'),
    storage: pick('Storage') ?? 'auto',
  };
}

export function parseLsusbDevices(text) {
  return String(text ?? '').trim().split('\n').filter(Boolean).map(line => {
    const m = /^Bus (\d+) Device (\d+):\s+ID ([0-9a-f]{4}):([0-9a-f]{4})\s*(.*)$/i.exec(line.trim());
    if (!m) return null;
    return {
      bus: m[1],
      device: m[2],
      vendorId: m[3],
      productId: m[4],
      name: m[5].trim(),
      id: `${m[3]}:${m[4]}`,
    };
  }).filter(Boolean);
}

export function classifyUsbAutosuspend(control) {
  const val = String(control ?? '').trim().toLowerCase();
  if (val === 'auto') return { enabled: true, label: 'autosuspend allowed' };
  if (val === 'on') return { enabled: false, label: 'always on (no autosuspend)' };
  return { enabled: false, label: val || 'unknown' };
}

export function parseCoredumpList(text) {
  const lines = String(text ?? '').trim().split('\n').slice(1);
  const entries = lines.map(line => {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) return null;
    return {
      time: `${cols[0]} ${cols[1]}`,
      pid: cols[2],
      uid: cols[3],
      signal: cols[4],
      comm: cols.slice(5, -2).join(' ') || cols[5],
      size: cols.at(-1),
    };
  }).filter(Boolean);
  return { count: entries.length, entries: entries.slice(0, 50) };
}

export function parseCoredumpConf(text) {
  const raw = String(text ?? '');
  const pick = key => {
    const m = new RegExp(`^#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  return {
    processSizeMax: pick('ProcessSizeMax'),
    externalSizeMax: pick('ExternalSizeMax'),
    maxUse: pick('MaxUse'),
    keepFree: pick('KeepFree'),
  };
}

export function parseSmartctlSummary(text) {
  const raw = String(text ?? '');
  const reallocated = Number.parseInt(/Reallocated_Sector_Ct.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '', 10);
  const pending = Number.parseInt(/Current_Pending_Sector.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '', 10);
  const powerOn = Number.parseInt(/Power_On_Hours.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '', 10);
  const temp = Number.parseInt(/Temperature_Celsius.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '', 10);
  const health = /SMART overall-health self-assessment test result:\s*(\w+)/i.exec(raw)?.[1] ?? null;
  const level = (Number.isFinite(reallocated) && reallocated > 0)
    || (Number.isFinite(pending) && pending > 0)
    || (health && !/passed/i.test(health)) ? 'warning' : 'healthy';
  return { health, reallocated, pending, powerOnHours: powerOn, temperatureC: temp, level };
}

export function parseNvmeSmartLog(text) {
  const raw = String(text ?? '');
  const pctUsed = Number.parseInt(/percentage_used\s*:\s*(\d+)%/i.exec(raw)?.[1] ?? '', 10);
  const mediaErrors = Number.parseInt(/media_errors\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const powerHours = Number.parseInt(/power_on_hours\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const temp = Number.parseInt(/temperature\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const level = (Number.isFinite(pctUsed) && pctUsed >= 80) || (Number.isFinite(mediaErrors) && mediaErrors > 0)
    ? 'warning' : 'healthy';
  return { percentageUsed: pctUsed, mediaErrors, powerOnHours: powerHours, temperatureC: temp, level };
}

export function parsePackageCacheBreakdown(rows = []) {
  const total = rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0);
  return { rows, totalBytes: total };
}

export function parseLogrotateFile(name, text) {
  const raw = String(text ?? '');
  const rotate = Number.parseInt(/\brotate\s+(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const frequency = /\b(daily|weekly|monthly|yearly)\b/i.exec(raw)?.[1]?.toLowerCase() ?? 'unknown';
  let compress = false;
  for (const line of raw.split('\n')) {
    const directive = line.replace(/#.*/, '').trim().toLowerCase();
    if (/^compress\b/.test(directive)) compress = true;
    if (/^nocompress\b/.test(directive)) compress = false;
  }
  const missingok = /\bmissingok\b/i.test(raw);
  const issues = [];
  if (Number.isFinite(rotate) && rotate > 52) issues.push('Excessive retention — consider lowering rotate count.');
  if (!compress && raw.length > 40) issues.push('Compression disabled — logs may grow quickly.');
  return { name, rotate, frequency, compress, missingok, issues };
}

export function parseEnvironmentLine(line, source) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const exportMatch = /^export\s+([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
  const plainMatch = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
  const m = exportMatch ?? plainMatch;
  if (!m) return null;
  const value = m[2];
  const quoted = value.length >= 2
    && ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'")));
  return { name: m[1], value: quoted ? value.slice(1, -1) : value, source };
}

export function parseLocalectlStatus(text) {
  const raw = String(text ?? '');
  return {
    systemLocale: /System Locale:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null,
    lang: /LANG=(\S+)/i.exec(raw)?.[1] ?? null,
    keymap: /VC Keymap:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null,
  };
}

export function parseTimedatectlStatus(text) {
  const raw = String(text ?? '');
  const ntp = /NTP service:\s*(\w+)/i.exec(raw)?.[1]?.trim() ?? null;
  const sync = /System clock synchronized:\s*(\w+)/i.exec(raw)?.[1]?.trim() ?? null;
  const timezone = /Time zone:\s*(\S+)/i.exec(raw)?.[1] ?? null;
  const issues = [];
  if (ntp && !/active|yes/i.test(ntp)) issues.push('NTP service inactive — enable systemd-timesyncd or chrony.');
  if (sync && !/yes/i.test(sync)) issues.push('Clock not synchronized.');
  return { ntp, synchronized: sync, timezone, issues };
}

export function parseResolvedConf(text) {
  const raw = String(text ?? '');
  const pick = key => {
    const m = new RegExp(`^\\s*#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  const dns = (pick('DNS') ?? '').split(/\s+/).filter(Boolean);
  const dot = pick('DNSOverTLS') ?? 'no';
  return { dns, dnsOverTls: dot, dnsSec: pick('DNSSEC') };
}

export function recommendDnsOverTls(provider = 'cloudflare') {
  const providers = {
    cloudflare: { dns: '1.1.1.1#cloudflare-dns.com', dot: 'yes' },
    quad9: { dns: '9.9.9.9#dns.quad9.net', dot: 'yes' },
    google: { dns: '8.8.8.8#dns.google', dot: 'opportunistic' },
  };
  return providers[provider] ?? providers.cloudflare;
}

export function parseFlatpakOverrides(text) {
  const perms = [];
  for (const line of String(text ?? '').split('\n')) {
    const fs = /--filesystem=(\S+)/.exec(line);
    if (fs) perms.push({ type: 'filesystem', value: fs[1] });
    const socket = /--socket=(\S+)/.exec(line);
    if (socket) perms.push({ type: 'socket', value: socket[1] });
  }
  return perms;
}

export function analyzeCacheDirectory(name, bytes, mtimeMs, thresholdDays = 30) {
  const ageDays = mtimeMs ? (Date.now() - mtimeMs) / (86400 * 1000) : null;
  const large = bytes > 200 * 1024 * 1024;
  const stale = ageDays != null && ageDays > thresholdDays;
  return { name, bytes, ageDays, large, stale, reclaimable: large || stale };
}

export function buildTimerGanttSlots(timers = [], hours = 24) {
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

export function analyzeServiceRestartPolicy(unit, props = {}) {
  const restart = props.Restart ?? 'no';
  const burst = Number.parseInt(props.StartLimitBurst ?? '', 10);
  const critical = /pipewire|sddm|gdm|display-manager|NetworkManager|systemd-logind|kwin/i.test(unit);
  const issues = [];
  if (critical && restart === 'no') issues.push('Critical desktop service has no Restart= policy.');
  if (restart === 'always' && !Number.isFinite(burst)) issues.push('Restart=always without StartLimitBurst risks tight restart loops.');
  let recommendation = null;
  if (critical && restart === 'no') {
    recommendation = { Restart: 'on-failure', RestartSec: '2s', StartLimitBurst: '5' };
  }
  return { unit, restart, restartSec: props.RestartSec ?? null, startLimitBurst: burst, critical, issues, recommendation };
}

export function categorizeKernelMessages(lines = []) {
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

export function detectDeepMetricsTooling({ bpftrace, bcc, perf, kpatch } = {}) {
  return {
    bpftrace: !!bpftrace,
    bcc: !!bcc,
    perf: !!perf,
    kpatch: !!kpatch,
    note: 'BPF/perf launch profiling requires bpfcc-tools or bpftrace plus root — advisory only in this build.',
  };
}

export function buildMotdHealthScript(snapshot) {
  const shellQuote = value => `'${String(value ?? '').replace(/'/g, "'\"'\"'")}'`;
  const addLine = value => lines.push(`printf '%s\\n' ${shellQuote(value)}`);
  const lines = [
    '#!/bin/sh',
    '# Generated by Performance Mode Manager — system health MOTD',
  ];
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
