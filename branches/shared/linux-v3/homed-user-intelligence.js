// Homed / user intelligence — features 99–106 (homectl, passwd, sudoers, namespaces).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';
import { parseLsnsOutput } from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';

export function parseHomectlList(text) {
  const users = [];
  for (const line of String(text ?? '').trim().split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === 'NAME') continue;
    users.push({
      name: cols[0],
      uid: Number.parseInt(cols[1], 10),
      status: cols[2] ?? null,
      storage: cols[3] ?? null,
    });
  }
  return users;
}

export function auditPasswdPolicy(passwdText = '', loginDefsText = '') {
  const lines = String(passwdText ?? '').trim().split('\n').filter(l => l && !l.startsWith('#'));
  const defs = parseKeyValueFile(loginDefsText, { sep: '\t' });
  const systemUsers = [];
  const nologinUsers = [];
  for (const line of lines) {
    const cols = line.split(':');
    if (cols.length < 7) continue;
    const name = cols[0];
    const uid = Number.parseInt(cols[2], 10);
    const shell = cols[6];
    if (uid < 1000 && name !== 'root') systemUsers.push({ name, uid, shell });
    if (shell === '/usr/sbin/nologin' || shell === '/bin/false') nologinUsers.push(name);
  }
  const hints = [];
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

export function scanSudoersRisk(text, source = 'sudoers') {
  const risks = [];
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

export function summarizeUserNamespaces({ unprivilegedUserns, uidMapAvailable } = {}) {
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

export function parseLingeringUsers(text) {
  const users = [];
  for (const line of String(text ?? '').trim().split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2) continue;
    const user = cols[0];
    const state = cols[1];
    if (/linger/i.test(state) || state === 'yes') users.push({ user, state });
  }
  return users;
}

export async function readSudoersRiskFiles() {
  const risks = [];
  const main = await readSys('/etc/sudoers');
  if (main) risks.push(...scanSudoersRisk(main, '/etc/sudoers'));
  try {
    const dir = await fs.readdir('/etc/sudoers.d');
    for (const file of dir.slice(0, 24)) {
      if (!/^[a-zA-Z0-9._-]+$/.test(file)) continue;
      const text = await readSys(path.join('/etc/sudoers.d', file));
      if (text) risks.push(...scanSudoersRisk(text, `/etc/sudoers.d/${file}`));
    }
  } catch { /* sudoers.d optional */ }
  return risks;
}

export async function inventoryHomedUsers() {
  const list = parseHomectlList(await cmd('homectl', ['list'], 10_000) ?? '');
  const available = list.length > 0 || (await cmd('which', ['homectl'])) != null;
  return {
    available,
    features: {
      99: makeFeature(
        available ? (list.length ? 'ok' : 'info') : 'unavailable',
        { users: list },
        available
          ? list.length
            ? `${list.length} systemd-homed user(s): ${list.map(u => u.name).join(', ')}`
            : 'homectl available but no homed users registered'
          : 'homectl unavailable — systemd-homed not installed or not in use',
        [],
      ),
    },
  };
}

export async function checkSystemdHomedStatus() {
  const active = (await cmd('systemctl', ['is-active', 'systemd-homed.service']))?.trim();
  const enabled = (await cmd('systemctl', ['is-enabled', 'systemd-homed.service']))?.trim();
  const portable = (await cmd('systemctl', ['is-active', 'systemd-homed-activate.service']))?.trim();
  const available = active != null || enabled != null;
  const running = active === 'active';
  return {
    available,
    features: {
      100: makeFeature(
        available ? (running ? 'ok' : 'info') : 'unavailable',
        { active, enabled, portable },
        available
          ? `systemd-homed: ${active ?? 'unknown'} (enabled=${enabled ?? 'n/a'})`
          : 'systemd-homed service status unavailable',
        !running && enabled === 'enabled'
          ? ['systemd-homed is enabled but not active — check journal for mount/policy errors']
          : [],
      ),
    },
  };
}

export async function auditPasswdPolicyFeature() {
  const passwd = await readSys('/etc/passwd');
  const loginDefs = await readSys('/etc/login.defs');
  const audit = auditPasswdPolicy(passwd, loginDefs);
  const available = passwd != null;
  return {
    available,
    features: {
      101: makeFeature(
        available ? (audit.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        audit,
        available
          ? `${audit.accountCount} passwd entries; ${audit.hints.length} policy hint(s)`
          : '/etc/passwd unavailable',
        audit.hints,
      ),
    },
  };
}

export async function scanSudoersRiskFeature() {
  const risks = await readSudoersRiskFiles();
  const critical = risks.filter(r => r.severity === 'critical');
  const available = risks.length > 0 || (await readSys('/etc/sudoers')) != null;
  return {
    available,
    features: {
      102: makeFeature(
        available ? (critical.length ? 'error' : risks.length ? 'warning' : 'ok') : 'unavailable',
        { risks: risks.slice(0, 20), total: risks.length },
        available
          ? risks.length
            ? `${risks.length} sudoers risk(s) detected (${critical.length} critical)`
            : 'No high-risk sudoers patterns in scanned files'
          : 'sudoers risk scan unavailable',
        risks.length
          ? ['Review sudoers entries — guidance only, never auto-edit /etc/sudoers']
          : [],
      ),
    },
  };
}

export async function checkUserNamespaceAvailability() {
  const unprivilegedUserns = await readSys('/proc/sys/kernel/unprivileged_userns_clone')
    ?? await readSys('/proc/sys/user/max_user_namespaces');
  const maxUserNs = await readSys('/proc/sys/user/max_user_namespaces');
  const summary = summarizeUserNamespaces({
    unprivilegedUserns,
    uidMapAvailable: maxUserNs != null,
  });
  const available = unprivilegedUserns != null || maxUserNs != null;
  return {
    available,
    features: {
      103: makeFeature(
        available ? 'ok' : 'unavailable',
        summary,
        summary.message,
        !summary.enabled ? ['Enable unprivileged userns only if your threat model allows rootless containers'] : [],
      ),
    },
  };
}

export async function inventoryNamespaces() {
  const lsns = parseLsnsOutput(await cmd('lsns', ['--output-all'], 10_000) ?? '');
  const available = lsns.total > 0 || (await cmd('which', ['lsns'])) != null;
  return {
    available,
    features: {
      104: makeFeature(
        available ? 'ok' : 'unavailable',
        lsns,
        available
          ? `${lsns.total} namespace entries sampled; types: ${Object.entries(lsns.byType).map(([k, v]) => `${k}=${v}`).join(', ')}`
          : 'lsns unavailable',
        [],
      ),
    },
  };
}

export async function auditUserSliceLimits() {
  const userSlice = '/sys/fs/cgroup/user.slice';
  const memMax = await readSys(path.join(userSlice, 'memory.max'));
  const memCurrent = await readSys(path.join(userSlice, 'memory.current'));
  const memHigh = await readSys(path.join(userSlice, 'memory.high'));
  const memoryMax = parseCgroupMemoryMax(memMax);
  const memoryCurrent = Number.parseInt(String(memCurrent ?? '').trim(), 10);
  const usagePct = memoryMax.bytes && Number.isFinite(memoryCurrent)
    ? Math.round((memoryCurrent / memoryMax.bytes) * 100)
    : null;
  const cap = {
    path: userSlice,
    memoryMax,
    memoryHigh: memHigh,
    memoryCurrent: Number.isFinite(memoryCurrent) ? memoryCurrent : null,
    usagePct,
    nearLimit: usagePct != null && usagePct >= 85,
  };
  const available = memCurrent != null || memMax != null;
  return {
    available,
    features: {
      105: makeFeature(
        available ? (cap.nearLimit ? 'warning' : 'ok') : 'unavailable',
        cap,
        available
          ? cap.memoryMax.unlimited
            ? 'user.slice has no memory.max cap'
            : `user.slice memory usage ${cap.usagePct ?? 'n/a'}% of memory.max`
          : 'user.slice cgroup limits unavailable',
        cap.nearLimit ? ['Raise user.slice memory limits or reduce per-user RSS'] : [],
      ),
    },
  };
}

export async function inventoryLingeringUsers() {
  const text = await cmd('loginctl', ['list-users', '--no-legend'], 8000);
  const users = parseLingeringUsers(text ?? '');
  const lingerList = [];
  for (const row of users.slice(0, 12)) {
    const show = await cmd('loginctl', ['show-user', row.user, '-p', 'Linger'], 5000);
    const linger = /Linger=yes/i.test(show ?? '');
    if (linger) lingerList.push({ user: row.user, linger: true });
  }
  const available = text != null;
  return {
    available,
    features: {
      106: makeFeature(
        available ? (lingerList.length ? 'info' : 'ok') : 'unavailable',
        { lingering: lingerList, scannedUsers: users.length },
        available
          ? `${lingerList.length} user(s) with lingering enabled`
          : 'loginctl user linger inventory unavailable',
        lingerList.length ? ['Lingering users keep services running at logout — review for idle resource use'] : [],
      ),
    },
  };
}

export async function collectHomedUserIntelligence() {
  const parts = await Promise.all([
    inventoryHomedUsers(),
    checkSystemdHomedStatus(),
    auditPasswdPolicyFeature(),
    scanSudoersRiskFeature(),
    checkUserNamespaceAvailability(),
    inventoryNamespaces(),
    auditUserSliceLimits(),
    inventoryLingeringUsers(),
  ]);
  const features = {};
  let available = false;
  for (const part of parts) {
    if (part.available) available = true;
    Object.assign(features, part.features);
  }
  return { available, features };
}