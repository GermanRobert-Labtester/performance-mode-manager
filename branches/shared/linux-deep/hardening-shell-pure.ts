// Hardening / shell intelligence — features 126–150.
// Pure + shared decls (async collectors live in hardening-shell-intelligence.ts).

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, cmdAllowingPartial, readSys, readProcPid, listProcPids, makeFeature, samplePids, type FeatureMap,
} from './helpers.js';

const SECRET_PATTERNS = [
  /API[_-]?KEY/i, /SECRET/i, /TOKEN/i, /PASSWORD/i, /AWS_/i, /PRIVATE[_-]?KEY/i,
];

export function parseSysctlHardening(values: Readonly<Record<string, string | null>> = {}) {
  const checks = [
    { key: 'kernel.kptr_restrict', want: '2', label: 'KPTR restrict' },
    { key: 'kernel.dmesg_restrict', want: '1', label: 'dmesg restrict' },
    { key: 'kernel.unprivileged_bpf_disabled', want: '1', label: 'unprivileged BPF disabled' },
    { key: 'kernel.yama.ptrace_scope', want: '1', label: 'ptrace scope' },
    { key: 'fs.protected_symlinks', want: '1', label: 'protected symlinks' },
  ];
  return checks.map(c => ({
    ...c,
    actual: values[c.key] ?? null,
    ok: values[c.key] === c.want,
  }));
}

/**
 * Normalize `find -ls` output into rows.
 *
 * Deliberately does not truncate: both callers use the returned length as the
 * reported finding count, and both slice their own display sample. A cap here
 * silently understated the count and — because feature 127 escalates above 80
 * rows — held the SUID audit permanently below its own warning threshold.
 */
export function parseFindSuid(lines: readonly string[] = []) {
  return lines.map(l => l.trim()).filter(Boolean);
}

/** True when a `find -ls` row's mode field has the sticky bit (`t`/`T`), not merely "tmp" in the path. */
export function hasStickyBit(line: string): boolean {
  return /(?:^|\s)[bcdlps-][r-][w-][xsS-][r-][w-][xsS-][r-][w-][tT](?:\s|$)/.test(String(line));
}

export function auditPathEntries(pathVar = '') {
  const entries = String(pathVar).split(':').filter(Boolean);
  const issues: Array<{ readonly entry: string; readonly issue: string }> = [];
  for (const e of entries) {
    if (e === '.') issues.push({ entry: e, issue: 'CWD in PATH' });
    if (e.startsWith('~/') || e === '~') issues.push({ entry: e, issue: 'Home-relative PATH' });
    if (/^\s*$/.test(e)) issues.push({ entry: e, issue: 'Empty PATH segment' });
  }
  return { entries, issues };
}

export function scanEnvironSecrets(pairs: ReadonlyArray<readonly [string, unknown]> = []) {
  const leaks: Array<{ readonly key: string; readonly preview: string }> = [];
  for (const [key, value] of pairs) {
    if (SECRET_PATTERNS.some(p => p.test(key))) {
      leaks.push({ key, preview: String(value).slice(0, 4) + '…' });
    }
  }
  return leaks;
}

export function auditShellHistory(lines: readonly string[] = []) {
  const risks: Array<{ readonly type: string; readonly line: string }> = [];
  for (const line of lines) {
    if (/curl.*\|.*sh|wget.*\|.*bash/i.test(line)) risks.push({ type: 'pipe-to-shell', line: line.trim() });
    if (/--password[=\s]|PASS=/.test(line)) risks.push({ type: 'inline-secret', line: line.trim().slice(0, 80) });
  }
  return risks;
}

export function checkXdgCompliance(env: Readonly<Record<string, unknown>> = {}) {
  const required = ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME'];
  const missing = required.filter(k => !env[k]);
  return { missing, compliant: missing.length === 0 };
}

