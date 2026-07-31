// Homed / user intelligence — features 99–106 (homectl, passwd, sudoers, namespaces).
// Async collectors extracted from homed-user-intelligence.ts.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';
import { parseLsnsOutput } from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseHomectlList,
  auditPasswdPolicy,
  scanSudoersRisk,
  summarizeUserNamespaces,
  parseLingeringUsers,
} from './homed-user-pure.js';

export async function readSudoersRiskFiles() {
  const risks: ReturnType<typeof scanSudoersRisk> = [];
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

export {
  scanSudoersRiskFeature,
  checkUserNamespaceAvailability,
  inventoryNamespaces,
  auditUserSliceLimits,
  inventoryLingeringUsers,
} from './homed-user-collectors-part2.js';
