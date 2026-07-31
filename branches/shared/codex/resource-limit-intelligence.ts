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

export interface LimitValue {
  readonly soft: number;
  readonly hard: number;
}

export type ProcLimits = Record<string, LimitValue>;

export interface FdSample {
  readonly openFds?: number;
  readonly timestamp?: number;
}

export interface ResourceLimitRow {
  readonly limits?: ProcLimits;
  readonly nonDefault?: readonly string[];
  readonly [key: string]: unknown;
}

export function parseProcLimits(text: unknown): ProcLimits {
  const limits: ProcLimits = {};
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

export function computeFdUsage({ openFds, softLimit }: { readonly openFds: number; readonly softLimit?: number }) {
  if (!Number.isFinite(openFds) || typeof softLimit !== 'number' || !Number.isFinite(softLimit) || softLimit <= 0) {
    return { ratio: null, level: 'unknown' };
  }
  const ratio = openFds / softLimit;
  let level = 'ok';
  if (ratio >= FD_CRITICAL_RATIO) level = 'critical';
  else if (ratio >= FD_WARN_RATIO) level = 'warning';
  return { ratio, level, openFds, softLimit };
}

export function detectFdLeak(samples: readonly FdSample[] = []) {
  if (samples.length < FD_LEAK_MIN_SAMPLES) return { leaking: false, reason: 'insufficient_samples' };
  const counts = samples.map(s => s.openFds)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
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

type FdRemediationInput =
  | { readonly launchMethod: 'systemd'; readonly pid?: number; readonly unitName?: string }
  | { readonly launchMethod: 'pam'; readonly pid: number; readonly unitName?: string };

export function buildFdRemediation({ launchMethod, pid, unitName }: FdRemediationInput) {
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

export function auditResourceLimits(rows: readonly ResourceLimitRow[] = []) {
  const nonDefault = rows.filter(row => row.nonDefault?.length);
  return {
    total: rows.length,
    nonDefaultCount: nonDefault.length,
    elevatedRtprio: rows.filter(r => (r.limits?.['Max realtime priority']?.soft ?? 0) > 0),
    reducedAs: rows.filter(r => {
      const as = r.limits?.['Max address space']?.soft;
      return typeof as === 'number' && Number.isFinite(as) && as !== Infinity && as < 8 * 1024 * 1024 * 1024;
    }),
    rows: nonDefault.slice(0, 50),
  };
}

export function parseSystemdLimitValue(raw: unknown): number {
  const text = String(raw ?? '').trim();
  if (!text || text === 'infinity') return Infinity;
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) ? n : Infinity;
}

export function parseSystemdDeclaredLimits(showText: unknown = ''): ProcLimits {
  const declared: ProcLimits = {};
  for (const [systemdKey, procKey] of Object.entries(SYSTEMD_LIMIT_MAP)) {
    const m = new RegExp(`^${systemdKey}=([^\\n]+)`, 'm').exec(String(showText ?? ''));
    if (!m) continue;
    const soft = parseSystemdLimitValue(m[1]);
    declared[procKey] = { soft, hard: soft };
  }
  return declared;
}

export function compareUnitDeclaredLimits(declared: ProcLimits = {}, actual: ProcLimits = {}) {
  const mismatches: Array<{ key: string; field: 'soft'; expected: number; actual: number }> = [];
  for (const [key, expected] of Object.entries(declared)) {
    const live = actual[key];
    if (!live) continue;
    if (expected.soft != null && live.soft !== expected.soft) {
      mismatches.push({ key, field: 'soft', expected: expected.soft, actual: live.soft });
    }
  }
  return mismatches;
}
