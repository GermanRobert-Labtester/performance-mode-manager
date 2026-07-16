// Per-process FD leak detection and RLIMIT_* audit.

export const FD_WARN_RATIO = 0.80;
export const FD_CRITICAL_RATIO = 0.95;
export const FD_LEAK_MIN_SAMPLES = 4;
export const FD_LEAK_GROWTH_THRESHOLD = 0.15;

export const SYSTEMD_LIMIT_MAP = Object.freeze({
  LimitNOFILE: 'Max open files',
  LimitNPROC: 'Max processes',
  LimitCORE: 'Max core file size',
  LimitSTACK: 'Max stack size',
  LimitRSS: 'Max resident set',
  LimitAS: 'Max address space',
  LimitMEMLOCK: 'Max locked memory',
  LimitRTTIME: 'Max realtime timeout',
});

export const RLIMIT_MAP = Object.freeze({
  'Max open files': 'nofile',
  'Max core file size': 'core',
  'Max data size': 'data',
  'Max stack size': 'stack',
  'Max resident set': 'rss',
  'Max address space': 'as',
  'Max processes': 'nproc',
  'Max realtime priority': 'rtprio',
  'Max realtime timeout': 'rttime',
});

export function parseProcLimits(text) {
  const limits = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(Max \w+(?: \w+)*)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (!match) continue;
    const soft = match[2] === 'unlimited' ? Infinity : Number.parseInt(match[2], 10);
    const hard = match[3] === 'unlimited' ? Infinity : Number.parseInt(match[3], 10);
    limits[match[1]] = {
      soft: Number.isFinite(soft) ? soft : Infinity,
      hard: Number.isFinite(hard) ? hard : Infinity,
    };
  }
  return limits;
}

export function computeFdUsage({ openFds, softLimit }) {
  if (!Number.isFinite(openFds) || !Number.isFinite(softLimit) || softLimit <= 0) {
    return { ratio: null, level: 'unknown' };
  }
  const ratio = openFds / softLimit;
  let level = 'ok';
  if (ratio >= FD_CRITICAL_RATIO) level = 'critical';
  else if (ratio >= FD_WARN_RATIO) level = 'warning';
  return { ratio, level, openFds, softLimit };
}

export function detectFdLeak(samples = []) {
  if (samples.length < FD_LEAK_MIN_SAMPLES) return { leaking: false, reason: 'insufficient_samples' };
  const counts = samples.map(s => s.openFds).filter(Number.isFinite);
  if (counts.length < FD_LEAK_MIN_SAMPLES) return { leaking: false, reason: 'insufficient_samples' };
  const first = counts[0];
  const last = counts[counts.length - 1];
  if (first <= 0) return { leaking: false, reason: 'baseline_zero' };
  const growth = (last - first) / first;
  const monotonic = counts.every((c, i) => i === 0 || c >= counts[i - 1]);
  if (monotonic && growth >= FD_LEAK_GROWTH_THRESHOLD) {
    return { leaking: true, growth, first, last };
  }
  return { leaking: false, growth };
}

export function buildFdRemediation({ launchMethod, pid, unitName }) {
  if (launchMethod === 'systemd') {
    return {
      method: 'systemd',
      hint: `Add LimitNOFILE= to ${unitName ?? 'the service unit'}. PAM limits.conf does not affect systemd services.`,
      unitFile: unitName,
    };
  }
  return {
    method: 'pam',
    hint: 'Add a nofile entry to /etc/security/limits.conf for the login user.',
    pid,
  };
}

export function auditResourceLimits(rows = []) {
  const nonDefault = rows.filter(row => row.nonDefault?.length);
  return {
    total: rows.length,
    nonDefaultCount: nonDefault.length,
    elevatedRtprio: rows.filter(r => (r.limits?.['Max realtime priority']?.soft ?? 0) > 0),
    reducedAs: rows.filter(r => {
      const as = r.limits?.['Max address space']?.soft;
      return Number.isFinite(as) && as !== Infinity && as < 8 * 1024 * 1024 * 1024;
    }),
    rows: nonDefault.slice(0, 50),
  };
}

export function parseSystemdLimitValue(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text === 'infinity') return Infinity;
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) ? n : Infinity;
}

export function parseSystemdDeclaredLimits(showText = '') {
  const declared = {};
  for (const [systemdKey, procKey] of Object.entries(SYSTEMD_LIMIT_MAP)) {
    const m = new RegExp(`^${systemdKey}=([^\\n]+)`, 'm').exec(String(showText ?? ''));
    if (!m) continue;
    const soft = parseSystemdLimitValue(m[1]);
    declared[procKey] = { soft, hard: soft };
  }
  return declared;
}

export function compareUnitDeclaredLimits(declared = {}, actual = {}) {
  const mismatches = [];
  for (const [key, expected] of Object.entries(declared)) {
    const live = actual[key];
    if (!live) continue;
    if (expected.soft != null && live.soft !== expected.soft) {
      mismatches.push({ key, field: 'soft', expected: expected.soft, actual: live.soft });
    }
  }
  return mismatches;
}