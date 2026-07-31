// Homed / user intelligence — features 99–106 (homectl, passwd, sudoers, namespaces).
// Pure + shared decls (async collectors live in homed-user-intelligence.ts).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';
import { parseLsnsOutput } from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export function parseHomectlList(text: unknown) {
  const users: Array<{ name: string; uid: number; status: string | null; storage: string | null }> = [];
  for (const line of String(text ?? '').trim().split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === 'NAME') continue;
    users.push({
      name: cols[0] ?? '',
      uid: Number.parseInt(cols[1], 10),
      status: cols[2] ?? null,
      storage: cols[3] ?? null,
    });
  }
  return users;
}

export function auditPasswdPolicy(passwdText: unknown = '', loginDefsText: unknown = '') {
  const lines = String(passwdText ?? '').trim().split('\n').filter(l => l && !l.startsWith('#'));
  const defs = parseKeyValueFile(loginDefsText, { sep: '\t' });
  const systemUsers: Array<{ name: string; uid: number; shell: string }> = [];
  const nologinUsers: string[] = [];
  for (const line of lines) {
    const cols = line.split(':');
    if (cols.length < 7) continue;
    const name = cols[0] ?? '';
    const uid = Number.parseInt(cols[2], 10);
    const shell = cols[6] ?? '';
    if (uid < 1000 && name !== 'root') systemUsers.push({ name, uid, shell });
    if (shell === '/usr/sbin/nologin' || shell === '/bin/false') nologinUsers.push(name);
  }
  const hints: string[] = [];
  if (Number.parseInt(defs.PASS_MAX_DAYS ?? '99999', 10) > 365) {
    hints.push('PASS_MAX_DAYS exceeds 365 — password rotation may be lax');
  }
  if (Number.parseInt(defs.PASS_MIN_LEN ?? '5', 10) < 12) {
    hints.push('PASS_MIN_LEN below 12 — consider stronger minimum in /etc/login.defs');
  }
  return {
    accountCount: lines.length,
    systemUsers: systemUsers.slice(0, 12),
    nologinCount: nologinUsers.length,
    loginDefs: {
      passMaxDays: defs.PASS_MAX_DAYS ?? null,
      passMinLen: defs.PASS_MIN_LEN ?? null,
      encryptMethod: defs.ENCRYPT_METHOD ?? null,
    },
    hints,
    level: hints.length ? 'warning' : 'ok',
  };
}

export function scanSudoersRisk(text: unknown, source: string = 'sudoers') {
  const risks: Array<{ source: string; line: string; severity: 'critical' | 'warning'; issue: string }> = [];
  const lines = String(text ?? '').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/NOPASSWD:\s*ALL/.test(trimmed)) {
      risks.push({ source, line: trimmed.slice(0, 120), severity: 'critical', issue: 'passwordless full sudo' });
    } else if (/NOPASSWD:/.test(trimmed)) {
      risks.push({ source, line: trimmed.slice(0, 120), severity: 'warning', issue: 'passwordless sudo for command set' });
    } else if (/\bALL=\(ALL\)\s+ALL\b/.test(trimmed)) {
      risks.push({ source, line: trimmed.slice(0, 120), severity: 'warning', issue: 'full sudo for user/group' });
    } else if (/\bALL=\(ALL:ALL\)\s+ALL\b/.test(trimmed)) {
      risks.push({ source, line: trimmed.slice(0, 120), severity: 'warning', issue: 'full sudo (ALL:ALL)' });
    }
  }
  return risks;
}

export function summarizeUserNamespaces({ unprivilegedUserns, uidMapAvailable }: {
  readonly unprivilegedUserns?: string | null;
  readonly uidMapAvailable?: boolean;
} = {}) {
  const enabled = unprivilegedUserns !== '0';
  return {
    unprivilegedUserns: unprivilegedUserns ?? null,
    uidMapAvailable: Boolean(uidMapAvailable),
    enabled,
    level: enabled ? 'ok' : 'info',
    message: enabled
      ? 'Unprivileged user namespaces enabled'
      : 'Unprivileged user namespaces disabled — rootless containers may be blocked',
  };
}

export function parseLingeringUsers(text: unknown) {
  const users: Array<{ user: string; state: string }> = [];
  for (const line of String(text ?? '').trim().split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    const user = cols[0] ?? '';
    const state = cols[1] ?? '';
    if (/linger/i.test(state) || state === 'yes') users.push({ user, state });
  }
  return users;
}

