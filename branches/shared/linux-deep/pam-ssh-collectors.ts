// PAM / SSH intelligence — features 21–36.
// Async collectors extracted from pam-ssh-intelligence.ts.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap,
} from './helpers.js';
import {
  parsePamStack,
  parsePamDenialLine,
  validatePamStackSafety,
  parseFaillockOutput,
  analyzePasswordPolicy,
  parseLimitsConf,
  scoreSshdConfig,
  parseSshAuditEvents,
  mapProxyJumpConfig,
  PAM_DIR,
  SSHD_CFG,
} from './pam-ssh-pure.js';

export async function listPamServices() {
  try {
    return (await fs.readdir(PAM_DIR)).filter(f => !f.startsWith('.'));
  } catch {
    return [];
  }
}
export async function visualizePamStacks() {
  const services = await listPamServices();
  const stacks = [];
  for (const svc of services.slice(0, 24)) {
    const text = await readSys(path.join(PAM_DIR, svc));
    if (text) stacks.push(parsePamStack(text, svc));
  }
  const available = stacks.length > 0;
  return {
    available,
    features: {
      21: makeFeature(
        available ? 'ok' : 'unavailable',
        { stacks: stacks.slice(0, 12) },
        `Parsed ${stacks.length} PAM service stacks`,
        [],
      ),
      36: makeFeature(
        available ? 'info' : 'unavailable',
        { sudoStack: stacks.find(s => s.service === 'sudo') ?? null },
        'Review sudo PAM stack alignment with system-auth',
        [],
      ),
    },
  };
}
export async function parsePamDenials() {
  const journal = await cmd('journalctl', ['--no-pager', '-n', '300', '--output=cat', '-g', 'pam_'], 12_000);
  const denials = (journal ?? '').split('\n').map(parsePamDenialLine).filter(Boolean);
  const available = denials.length > 0 || journal != null;
  return {
    available,
    features: {
      22: makeFeature(
        denials.length ? 'warning' : 'ok',
        { count: denials.length, recent: denials.slice(-15) },
        denials.length ? `${denials.length} PAM-related log lines in sample` : 'No PAM denials in journal sample',
        denials.length > 10 ? ['Investigate brute-force or misconfigured PAM modules'] : [],
      ),
    },
  };
}
export async function validatePamSafety() {
  const services = await listPamServices();
  const issues = [];
  for (const svc of ['login', 'sshd', 'sudo', 'system-auth'].filter(s => services.includes(s))) {
    const text = await readSys(path.join(PAM_DIR, svc));
    if (!text) continue;
    const stack = parsePamStack(text, svc);
    const safety = validatePamStackSafety(stack);
    if (safety.issues.length) issues.push({ service: svc, ...safety });
  }
  const available = issues.length > 0 || services.length > 0;
  return {
    available,
    features: {
      23: makeFeature(
        issues.some(i => i.issues.some(x => x.level === 'critical')) ? 'error' : issues.length ? 'warning' : 'ok',
        { issues },
        issues.length ? `${issues.length} services with PAM safety notes` : 'Core PAM stacks look conventional',
        issues.flatMap(i => i.issues.map(x => x.msg)),
      ),
      34: makeFeature(
        available ? 'info' : 'unavailable',
        { orderingRisks: issues },
        'PAM module ordering risks summarized',
        [],
      ),
    },
  };
}
export async function faillockStatus() {
  const out = await cmd('faillock', ['--user', os.userInfo().username]);
  const rows = parseFaillockOutput(out ?? '');
  const available = out != null;
  return {
    available,
    features: {
      24: makeFeature(
        available ? (rows.length ? 'warning' : 'ok') : 'unavailable',
        { rows },
        available
          ? rows.length ? `${rows.length} faillock entries for current user` : 'No faillock entries for current user'
          : 'faillock not available',
        !available ? ['Install libpwquality/faillock for account lockout visibility'] : [],
      ),
    },
  };
}
export async function auditPasswordPolicy() {
  const loginDefs = await readSys('/etc/login.defs');
  let pwquality = await readSys('/etc/security/pwquality.conf');
  if (!pwquality) pwquality = await readSys('/etc/pwquality.conf');
  const audit = analyzePasswordPolicy(loginDefs ?? '', pwquality ?? '');
  const available = loginDefs != null;
  return {
    available,
    features: {
      25: makeFeature(
        audit.hints.length ? 'warning' : 'ok',
        audit,
        audit.hints.length ? audit.hints.join('; ') : 'Password policy parameters within typical bounds',
        audit.hints,
      ),
    },
  };
}
export async function inspectSessionLimits() {
  const limits = await readSys('/etc/security/limits.conf');
  const rows = parseLimitsConf(limits ?? '');
  const nofile = rows.filter(r => r.item === 'nofile');
  const available = limits != null;
  return {
    available,
    features: {
      26: makeFeature(
        available ? 'ok' : 'unavailable',
        { rows: rows.slice(0, 30), nofile },
        `${rows.length} limits.conf entries; ${nofile.length} nofile rules`,
        nofile.length === 0 ? ['Consider explicit nofile limits for desktop sessions'] : [],
      ),
    },
  };
}

export {
  checkSssdHealth,
  scoreSshConfig,
  inventorySshKeys,
  tuneFail2ban,
  parseSshAuditLog,
  mapProxyJumpTopology,
} from './pam-ssh-collectors-part2.js';
