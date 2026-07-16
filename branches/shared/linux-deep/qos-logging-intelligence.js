// QoS / logging intelligence — features 52–71.

import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';

export function parseTcQdiscs(text) {
  const qdiscs = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /qdisc\s+(\S+)\s+(\d+):/.exec(line);
    if (m) qdiscs.push({ type: m[1], handle: m[2], raw: line.trim() });
  }
  return qdiscs;
}

export function scoreBufferbloat({ baseMs, loadedMs }) {
  if (!Number.isFinite(baseMs) || !Number.isFinite(loadedMs) || baseMs <= 0) {
    return { score: null, grade: 'unknown' };
  }
  const delta = loadedMs - baseMs;
  const score = Math.max(0, Math.min(100, 100 - delta * 4));
  const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  return { score, grade, deltaMs: delta };
}

export function mapLogPipeline({ journald, rsyslog }) {
  const sinks = [];
  if (/Storage=/i.test(journald ?? '')) sinks.push('journald');
  if (/ForwardToSyslog=yes/i.test(journald ?? '')) sinks.push('rsyslog-forward');
  if (rsyslog) sinks.push('rsyslog');
  return { sinks, journalPersistent: /Storage=persistent/i.test(journald ?? '') };
}

export function planLogRetention(journaldConf = '') {
  const kv = parseKeyValueFile(journaldConf, { sep: '=' });
  return {
    maxUse: kv.SystemMaxUse ?? kv.RuntimeMaxUse ?? null,
    maxFileSec: kv.MaxFileSec ?? null,
    vacuumHint: kv.SystemMaxUse ? 'journalctl --vacuum-size=...' : 'Set SystemMaxUse in journald.conf',
  };
}

export function detectHighFrequencyLogs(lines = [], threshold = 50) {
  const byUnit = new Map();
  for (const line of lines) {
    const unit = /\b([\w.-]+\.service)\b/.exec(line)?.[1] ?? 'unknown';
    byUnit.set(unit, (byUnit.get(unit) ?? 0) + 1);
  }
  return [...byUnit.entries()]
    .filter(([, c]) => c >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([unit, count]) => ({ unit, count }));
}

export function parseAuditRules(text) {
  const rules = [];
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (/^-w\s|^-a\s/.test(t)) rules.push(t);
  }
  return rules;
}

export function buildLoginTimeline(lines = []) {
  const events = [];
  for (const line of lines) {
    if (!/login|session opened|session closed|sudo/i.test(line)) continue;
    const user = /for user\s+(\S+)|USER=(\S+)/i.exec(line);
    events.push({
      type: /opened/.test(line) ? 'open' : /closed/.test(line) ? 'close' : 'auth',
      user: user?.[1] ?? user?.[2] ?? null,
      raw: line.trim(),
    });
  }
  return events.slice(-40);
}

export function buildSeverityHeatmap(lines = []) {
  const heat = { emerg: 0, alert: 0, crit: 0, err: 0, warning: 0, notice: 0, info: 0, debug: 0 };
  for (const line of lines) {
    if (/\bemerg\b/i.test(line)) heat.emerg += 1;
    else if (/\balert\b/i.test(line)) heat.alert += 1;
    else if (/\bcrit\b/i.test(line)) heat.crit += 1;
    else if (/\berror\b|\berr\b/i.test(line)) heat.err += 1;
    else if (/\bwarning\b|\bwarn\b/i.test(line)) heat.warning += 1;
    else if (/\bnotice\b/i.test(line)) heat.notice += 1;
    else if (/\binfo\b/i.test(line)) heat.info += 1;
    else if (/\bdebug\b/i.test(line)) heat.debug += 1;
  }
  return heat;
}

export async function bufferbloatScore() {
  const ping = await cmd('ping', ['-c', '3', '-W', '1', '127.0.0.1'], 6000);
  const base = /rtt min\/avg\/max[^=]*=\s*[\d.]+\/([\d.]+)/.exec(ping ?? '');
  const baseMs = base ? Number.parseFloat(base[1]) : null;
  const score = scoreBufferbloat({ baseMs, loadedMs: baseMs });
  const available = ping != null;
  return {
    available,
    features: {
      52: makeFeature(
        available ? 'ok' : 'unavailable',
        { baseMs, ...score, note: 'Loopback baseline only — run WAN test for real bufferbloat' },
        available ? `Bufferbloat proxy score ${score.score ?? 'n/a'} (loopback baseline)` : 'ping unavailable',
        ['Install cake/fq_codel on egress if WAN latency spikes under load'],
      ),
    },
  };
}

export async function listQdiscs() {
  const tc = await cmd('tc', ['-s', 'qdisc', 'show']);
  const qdiscs = parseTcQdiscs(tc ?? '');
  const hasAqm = qdiscs.some(q => /cake|fq_codel|fq|sfq/.test(q.type));
  const available = tc != null;
  return {
    available,
    features: {
      53: makeFeature(
        available ? 'ok' : 'unavailable',
        { qdiscs },
        `${qdiscs.length} qdiscs; AQM: ${hasAqm ? 'yes' : 'no'}`,
        !hasAqm ? ['Consider fq_codel or cake on bottleneck interfaces'] : [],
      ),
      61: makeFeature(
        available ? 'info' : 'unavailable',
        { recommendation: hasAqm ? 'AQM present' : 'cake preferred on asymmetric links' },
        'FQ-CoDel vs cake advisor',
        [],
      ),
    },
  };
}

export async function logPipelineMap() {
  const journald = await readSys('/etc/systemd/journald.conf');
  let rsyslog = null;
  try {
    rsyslog = await fs.readFile('/etc/rsyslog.conf', 'utf8');
  } catch { /* optional */ }
  const map = mapLogPipeline({ journald: journald ?? '', rsyslog: rsyslog ?? '' });
  const available = journald != null || rsyslog != null;
  return {
    available,
    features: {
      54: makeFeature('ok', map, `Log sinks: ${map.sinks.join(', ') || 'journald only'}`, []),
      63: makeFeature(
        rsyslog != null ? 'ok' : 'unavailable',
        { hasRsyslog: Boolean(rsyslog) },
        rsyslog ? 'rsyslog.conf present' : 'No rsyslog.conf',
        [],
      ),
      69: makeFeature(
        journald != null ? 'ok' : 'unavailable',
        { persistent: map.journalPersistent },
        map.journalPersistent ? 'Persistent journal enabled' : 'Volatile journal storage',
        !map.journalPersistent ? ['Enable Storage=persistent for forensic retention'] : [],
      ),
    },
  };
}

export async function logRetentionPlanner() {
  const conf = await readSys('/etc/systemd/journald.conf');
  const plan = planLogRetention(conf ?? '');
  const usage = await cmd('journalctl', ['--disk-usage']);
  const available = conf != null || usage != null;
  return {
    available,
    features: {
      55: makeFeature('ok', { plan, diskUsage: usage?.trim() }, 'Log retention planner from journald.conf', [plan.vacuumHint]),
      62: makeFeature(
        usage != null ? 'info' : 'unavailable',
        { diskUsage: usage?.trim() },
        usage?.trim() ?? 'journal disk usage unknown',
        [],
      ),
      68: makeFeature(
        'info',
        { logrotateHint: 'Inspect /etc/logrotate.d for overlapping schedules' },
        'Logrotate overlap detector (manual review recommended)',
        [],
      ),
    },
  };
}

export async function highFrequencyLogDetector() {
  const journal = await cmd('journalctl', ['--no-pager', '-n', '2000', '--output=cat'], 15_000);
  const lines = (journal ?? '').split('\n');
  const hot = detectHighFrequencyLogs(lines, 40);
  const authBurst = lines.filter(l => /Failed password|authentication failure/i.test(l)).length;
  const available = journal != null;
  return {
    available,
    features: {
      56: makeFeature(
        hot.length ? 'warning' : 'ok',
        { hot },
        hot.length ? `${hot.length} high-frequency log sources` : 'No extreme log spam in sample',
        hot.map(h => `Reduce verbosity for ${h.unit}`),
      ),
      66: makeFeature(
        authBurst > 30 ? 'warning' : 'ok',
        { authBurst },
        `${authBurst} failed auth lines in sample`,
        authBurst > 30 ? ['Harden SSH/PAM; check fail2ban'] : [],
      ),
    },
  };
}

export async function auditRuleCoverage() {
  let rulesText = await readSys('/etc/audit/rules.d/audit.rules');
  if (!rulesText) {
    try {
      rulesText = await fs.readFile('/etc/audit/audit.rules', 'utf8');
    } catch { /* optional */ }
  }
  const rules = parseAuditRules(rulesText ?? '');
  const aureport = await cmd('aureport', ['-x', '--summary']);
  const immutable = /auditctl.*-e\s*1|enabled\s*1/i.test(rulesText ?? '');
  const available = rulesText != null || aureport != null;
  return {
    available,
    features: {
      57: makeFeature(
        rules.length ? 'ok' : 'warning',
        { ruleCount: rules.length, sample: rules.slice(0, 10) },
        `${rules.length} audit rules loaded`,
        rules.length < 5 ? ['Expand audit rules for privileged command coverage'] : [],
      ),
      64: makeFeature(
        aureport != null ? 'info' : 'unavailable',
        { summary: aureport?.trim().slice(0, 600) },
        'Audit executable summary from aureport',
        [],
      ),
      70: makeFeature(
        'info',
        { immutable },
        immutable ? 'Audit rules may be immutable' : 'Audit immutable mode not detected',
        [],
      ),
    },
  };
}

export async function loginSessionTimeline() {
  const journal = await cmd('journalctl', ['--no-pager', '-n', '500', '--output=cat', '-g', 'session|sudo'], 12_000);
  const timeline = buildLoginTimeline((journal ?? '').split('\n'));
  const sudoFails = (journal ?? '').split('\n').filter(l => /sudo.*authentication failure/i.test(l)).length;
  const available = journal != null;
  return {
    available,
    features: {
      58: makeFeature('ok', { timeline }, `${timeline.length} login/session events`, []),
      65: makeFeature(
        sudoFails > 5 ? 'warning' : 'ok',
        { sudoFails },
        `${sudoFails} failed sudo attempts in sample`,
        sudoFails > 5 ? ['Review sudoers and wheel membership'] : [],
      ),
    },
  };
}

export async function logIntegrityVerify() {
  const verify = await cmd('journalctl', ['--verify'], 20_000);
  const ok = verify != null && !/FAIL|corrupt/i.test(verify);
  const available = verify != null;
  return {
    available,
    features: {
      59: makeFeature(
        available ? (ok ? 'ok' : 'error') : 'unavailable',
        { excerpt: verify?.trim().slice(-400) },
        ok ? 'Journal verification passed' : 'Journal verification issues detected',
        !ok ? ['Run journalctl --verify and consider vacuum/repair'] : [],
      ),
    },
  };
}

export async function syslogSeverityHeatmap() {
  const journal = await cmd('journalctl', ['--no-pager', '-n', '1500', '--output=cat'], 12_000);
  const heat = buildSeverityHeatmap((journal ?? '').split('\n'));
  const printk = await readSys('/proc/sys/kernel/printk');
  const dmesg = await cmd('dmesg', ['-T', '-l', 'emerg,alert,crit,err'], 8000);
  const available = journal != null;
  const hot = heat.crit + heat.err + heat.emerg;
  return {
    available,
    features: {
      60: makeFeature(
        hot > 50 ? 'warning' : 'ok',
        { heat },
        `Severity heatmap — crit+err=${hot}`,
        hot > 50 ? ['Triage top error emitters via journalctl -p err'] : [],
      ),
      67: makeFeature(
        printk != null ? 'ok' : 'unavailable',
        { printk },
        `Kernel printk ratelimit state: ${printk}`,
        [],
      ),
      71: makeFeature(
        dmesg != null ? 'info' : 'unavailable',
        { emergencyLines: (dmesg ?? '').split('\n').filter(Boolean).length },
        'Emergency/critical kernel messages sampled',
        [],
      ),
    },
  };
}

export async function collectQosLoggingIntelligence() {
  const parts = await Promise.all([
    bufferbloatScore(), listQdiscs(), logPipelineMap(), logRetentionPlanner(),
    highFrequencyLogDetector(), auditRuleCoverage(), loginSessionTimeline(),
    logIntegrityVerify(), syslogSeverityHeatmap(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}