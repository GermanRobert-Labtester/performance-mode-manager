// Quota / coredump intelligence — features 37–51.

import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';
import {
  parseCoredumpctlList, parseCrashJournal, unifyCrashTimeline,
} from '../codex/crash-intelligence.js';
import { matchKernelOops, hashOopsSignature } from '../codex/oops-pattern-database.js';

export function parseDfInodeUsage(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 6) continue;
    const iuse = Number.parseInt((cols[4] ?? '').replace('%', ''), 10);
    rows.push({
      filesystem: cols[0],
      mount: cols[cols.length - 1],
      iusePct: Number.isFinite(iuse) ? iuse : null,
      inodesTotal: cols[1] ?? null,
      inodesUsed: cols[2] ?? null,
    });
  }
  return rows;
}

export function parseRepquotaSummary(text) {
  const users = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/^#\d+/.test(line.trim())) continue;
    const cols = line.trim().split(/\s+/);
    users.push({ id: cols[0], used: cols[2], soft: cols[3], hard: cols[4], grace: cols[5] ?? null });
  }
  return users;
}

export function parseCoredumpConf(text) {
  const kv = parseKeyValueFile(text, { sep: '=' });
  return {
    storage: kv.Storage ?? kv.storage ?? 'external',
    maxUse: kv.MaxUse ?? kv.maxuse ?? null,
    processSizeMax: kv.ProcessSizeMax ?? null,
    externalSizeMax: kv.ExternalSizeMax ?? null,
  };
}

export function rankCrashFrequency(rows = [], windowHours = 168) {
  const byComm = new Map();
  for (const row of rows) {
    const key = row.comm ?? row.signal ?? 'unknown';
    byComm.set(key, (byComm.get(key) ?? 0) + 1);
  }
  const ranking = [...byComm.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([comm, count]) => ({ comm, count }));
  const total = rows.length;
  const ratePerDay = windowHours > 0 ? (total / windowHours) * 24 : total;
  return { total, ratePerDay, ranking, level: ratePerDay > 3 ? 'warning' : 'ok' };
}

export function assessCoredumpBudget(conf, listRows = []) {
  const withDump = listRows.filter(r => r.hasCoredump).length;
  const hints = [];
  if (conf.maxUse && /[^0-9]/.test(conf.maxUse)) hints.push(`MaxUse=${conf.maxUse}`);
  if (withDump > 20) hints.push(`${withDump} stored coredumps — vacuum old entries`);
  return { withDump, conf, hints };
}

export function extractOopsFrames(text) {
  const frames = [];
  for (const line of String(text ?? '').split('\n')) {
    const sym = /\b([a-zA-Z0-9_.]+)\+0x[0-9a-f]+\b/.exec(line);
    if (sym) frames.push(sym[1]);
    const bracket = /\[([a-zA-Z0-9_.]+)\]/.exec(line);
    if (bracket && /[a-z_]/.test(bracket[1])) frames.push(bracket[1]);
  }
  return [...new Set(frames)].slice(0, 20);
}

export async function quotaDashboard() {
  const repquota = await cmd('repquota', ['-as']);
  const xfs = await cmd('xfs_quota', ['-x', '-c', 'report', '/']);
  const users = parseRepquotaSummary(repquota ?? '');
  const available = repquota != null || xfs != null;
  return {
    available,
    features: {
      37: makeFeature(
        available ? 'ok' : 'unavailable',
        { repquotaUsers: users.slice(0, 20), xfsReport: xfs?.trim().slice(0, 1500) ?? null },
        available ? `Quota report: ${users.length} user rows` : 'quota tools not available',
        !available ? ['Install quota/xfsprogs for filesystem quota visibility'] : [],
      ),
      42: makeFeature(
        available ? 'info' : 'unavailable',
        { projectHint: xfs != null },
        xfs != null ? 'XFS project/group quota report available' : 'No XFS quota report',
        [],
      ),
      49: makeFeature(
        xfs != null ? 'info' : 'unavailable',
        { xfsSnippet: xfs?.trim().slice(0, 800) ?? null },
        'XFS realtime/project quota slice from xfs_quota',
        [],
      ),
    },
  };
}

export async function inodeExhaustionWarning() {
  const df = await cmd('df', ['-ih']);
  const rows = parseDfInodeUsage(df ?? '');
  const critical = rows.filter(r => (r.iusePct ?? 0) >= 90);
  const tune2fs = await cmd('tune2fs', ['-l', '/']);
  const available = df != null;
  return {
    available,
    features: {
      38: makeFeature(
        critical.length ? 'warning' : 'ok',
        { rows: rows.slice(0, 15), critical },
        critical.length
          ? `${critical.length} mounts above 90% inode use`
          : 'Inode usage within normal range',
        critical.map(c => `Investigate small-file churn on ${c.mount}`),
      ),
      48: makeFeature(
        tune2fs != null ? 'info' : 'unavailable',
        { reservedBlocks: /Reserved block count:\s*(\d+)/.exec(tune2fs ?? '')?.[1] ?? null },
        'ext4 reserved block metadata (root fs)',
        [],
      ),
    },
  };
}

export async function crashHistory() {
  const list = await cmd('coredumpctl', ['list', '--no-pager', '-n', '50']);
  const rows = parseCoredumpctlList(list ?? '');
  const apport = await cmd('systemctl', ['is-active', 'apport']);
  const available = list != null;
  return {
    available,
    features: {
      39: makeFeature(
        available ? 'ok' : 'unavailable',
        { rows: rows.slice(0, 25) },
        available ? `${rows.length} recent coredumpctl entries` : 'coredumpctl not available',
        [],
      ),
      44: makeFeature(
        'info',
        { abrtHint: 'Check /var/spool/abrt when using ABRT' },
        'ABRT spool path documented for manual inspection',
        [],
      ),
      50: makeFeature(
        apport != null ? 'ok' : 'unavailable',
        { apportActive: apport?.trim() },
        `Apport service: ${apport?.trim() ?? 'n/a'}`,
        [],
      ),
    },
  };
}

export async function crashFrequency() {
  const list = await cmd('coredumpctl', ['list', '--no-pager', '-n', '100']);
  const rows = parseCoredumpctlList(list ?? '');
  const journal = await cmd('journalctl', ['--no-pager', '-n', '500', '--output=cat', '-p', 'crit'], 12_000);
  const jEvents = parseCrashJournal(journal ?? '');
  const unified = unifyCrashTimeline([rows.map(r => ({ ...r, source: 'coredumpctl' })), jEvents]);
  const freq = rankCrashFrequency(unified);
  const oom = (journal ?? '').split('\n').filter(l => /oom|out of memory/i.test(l)).length;
  const available = list != null || journal != null;
  return {
    available,
    features: {
      40: makeFeature(
        freq.level === 'warning' ? 'warning' : 'ok',
        freq,
        `Crash rate ~${freq.ratePerDay.toFixed(1)}/day; top: ${freq.ranking[0]?.comm ?? 'n/a'}`,
        freq.level === 'warning' ? ['Stabilize top crashing comm before tuning performance'] : [],
      ),
      47: makeFeature(
        'info',
        { segfaultLines: jEvents.filter(e => e.signal === 'SIGSEGV').length },
        `${jEvents.filter(e => e.signal === 'SIGSEGV').length} SIGSEGV journal events in sample`,
        [],
      ),
      51: makeFeature(
        oom > 0 ? 'warning' : 'ok',
        { oomEvents: oom, unifiedCount: unified.length },
        oom ? `${oom} OOM-related journal lines correlated with crash timeline` : 'No OOM correlation in sample',
        oom > 0 ? ['Address memory pressure before chasing segfaults'] : [],
      ),
    },
  };
}

export async function coredumpBudget() {
  const confText = await readSys('/etc/systemd/coredump.conf');
  const conf = parseCoredumpConf(confText ?? '');
  const list = await cmd('coredumpctl', ['list', '--no-pager', '-n', '80']);
  const rows = parseCoredumpctlList(list ?? '');
  const budget = assessCoredumpBudget(conf, rows);
  const limits = await readSys('/etc/security/limits.conf');
  const coreLimit = /^\*\s+hard\s+core\s+(\S+)/im.exec(limits ?? '')?.[1] ?? null;
  const available = confText != null || list != null;
  return {
    available,
    features: {
      41: makeFeature(
        budget.hints.length ? 'warning' : 'ok',
        budget,
        `Coredump storage=${conf.storage}; ${budget.withDump} dumps with cores`,
        budget.hints,
      ),
      45: makeFeature(
        confText != null ? 'ok' : 'unavailable',
        { conf },
        'systemd-coredump.conf limits captured',
        [],
      ),
      46: makeFeature(
        coreLimit != null ? 'info' : 'unavailable',
        { coreLimit, systemdStorage: conf.storage },
        coreLimit
          ? `PAM core ulimit=${coreLimit} vs systemd Storage=${conf.storage}`
          : 'No explicit core ulimit in limits.conf',
        [],
      ),
    },
  };
}

export async function kernelOopsPatterns() {
  const dmesg = await cmd('dmesg', ['-T'], 10_000);
  const journal = dmesg ? null : await cmd('journalctl', ['-k', '--no-pager', '-n', '300', '--output=cat'], 12_000);
  const text = dmesg ?? journal ?? '';
  const frames = extractOopsFrames(text);
  const sig = hashOopsSignature(frames);
  const match = matchKernelOops(frames);
  const oopsLines = text.split('\n').filter(l => /oops|BUG:|Unable to handle/i.test(l));
  const available = text.length > 0;
  return {
    available,
    features: {
      43: makeFeature(
        match?.matched ? 'warning' : 'ok',
        { frames, signature: sig, match, oopsLines: oopsLines.slice(-8) },
        match?.matched
          ? `Matched oops pattern: ${match.pattern?.description ?? match.pattern?.id}`
          : `${oopsLines.length} oops-like kernel lines in sample`,
        match?.matched ? [match.pattern?.action ?? 'Review kernel/driver updates'] : [],
      ),
    },
  };
}

export async function collectQuotaCoredumpIntelligence() {
  const parts = await Promise.all([
    quotaDashboard(), inodeExhaustionWarning(), crashHistory(),
    crashFrequency(), coredumpBudget(), kernelOopsPatterns(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}