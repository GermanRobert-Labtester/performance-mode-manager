// Homed/user collectors (part 2).
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import { parseLsnsOutput } from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import {
  scanSudoersRisk,
  summarizeUserNamespaces,
  parseLingeringUsers,
} from './homed-user-pure.js';
import { readSudoersRiskFiles } from './homed-user-collectors.js';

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
  const lingerList: Array<{ user: string; linger: true }> = [];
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

