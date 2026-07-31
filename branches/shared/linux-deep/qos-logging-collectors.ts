// QoS / logging intelligence — features 52–71.
// Async collectors extracted from qos-logging-intelligence.ts.
import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap,
} from './helpers.js';
import {
  parseTcQdiscs,
  scoreBufferbloat,
  mapLogPipeline,
  planLogRetention,
  detectHighFrequencyLogs,
  parseAuditRules,
  buildLoginTimeline,
  buildSeverityHeatmap,
} from './qos-logging-pure.js';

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

