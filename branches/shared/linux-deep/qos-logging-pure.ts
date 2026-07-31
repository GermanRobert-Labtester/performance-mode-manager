// QoS / logging intelligence — features 52–71.
// Pure + shared decls (async collectors live in qos-logging-intelligence.ts).

import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap,
} from './helpers.js';

export function parseTcQdiscs(text: unknown) {
  const qdiscs: Array<{ readonly type: string; readonly handle: string; readonly raw: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /qdisc\s+(\S+)\s+(\d+):/.exec(line);
    if (m) qdiscs.push({ type: m[1], handle: m[2], raw: line.trim() });
  }
  return qdiscs;
}

export function scoreBufferbloat({ baseMs, loadedMs }: { readonly baseMs: number | null; readonly loadedMs: number | null }) {
  const missing = baseMs === null || loadedMs === null;
  const invalid = missing || !Number.isFinite(baseMs as number) || !Number.isFinite(loadedMs as number) || (baseMs as number) <= 0;
  if (invalid) {
    return { score: null, grade: 'unknown' };
  }
  const delta = loadedMs - baseMs;
  const score = Math.max(0, Math.min(100, 100 - delta * 4));
  const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  return { score, grade, deltaMs: delta };
}

export function mapLogPipeline({ journald, rsyslog }: { readonly journald?: string | null; readonly rsyslog?: string | null }) {
  const sinks: string[] = [];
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

export function detectHighFrequencyLogs(lines: readonly string[] = [], threshold = 50) {
  const byUnit = new Map<string, number>();
  for (const line of lines) {
    const unit = /\b([\w.-]+\.service)\b/.exec(line)?.[1] ?? 'unknown';
    byUnit.set(unit, (byUnit.get(unit) ?? 0) + 1);
  }
  return [...byUnit.entries()]
    .filter(([, c]) => c >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([unit, count]) => ({ unit, count }));
}

export function parseAuditRules(text: unknown) {
  const rules: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (/^-w\s|^-a\s/.test(t)) rules.push(t);
  }
  return rules;
}

export function buildLoginTimeline(lines: readonly string[] = []) {
  const events: Array<{ readonly type: string; readonly user: string | null; readonly raw: string }> = [];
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

const SEVERITY_PATTERNS: ReadonlyArray<readonly [keyof ReturnType<typeof emptyHeat>, RegExp]> = [
  ['emerg', /\bemerg\b/i],
  ['alert', /\balert\b/i],
  ['crit', /\bcrit\b/i],
  ['err', /\berror\b|\berr\b/i],
  ['warning', /\bwarning\b|\bwarn\b/i],
  ['notice', /\bnotice\b/i],
  ['info', /\binfo\b/i],
  ['debug', /\bdebug\b/i],
];

function emptyHeat() {
  return { emerg: 0, alert: 0, crit: 0, err: 0, warning: 0, notice: 0, info: 0, debug: 0 };
}

function severityBucket(line: string): keyof ReturnType<typeof emptyHeat> | null {
  for (const [key, re] of SEVERITY_PATTERNS) {
    if (re.test(line)) return key;
  }
  return null;
}

export function buildSeverityHeatmap(lines: readonly string[] = []) {
  const heat = emptyHeat();
  for (const line of lines) {
    const bucket = severityBucket(line);
    if (bucket) heat[bucket] += 1;
  }
  return heat;
}

