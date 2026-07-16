// PAM / SSH intelligence — features 21–36.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature, parseKeyValueFile,
} from './helpers.js';

const PAM_DIR = '/etc/pam.d';
const SSHD_CFG = '/etc/ssh/sshd_config';

export function parsePamStack(text, serviceName = 'unknown') {
  const entries = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 3) continue;
    const [type, control, module, ...args] = cols;
    entries.push({ type, control, module, args, raw: trimmed });
  }
  return { service: serviceName, entries };
}

export function parsePamDenialLine(line) {
  const text = String(line ?? '');
  if (!/pam_|authentication failure|account.*failed/i.test(text)) return null;
  const user = /for user\s+(\S+)/i.exec(text)?.[1]
    ?? /rhost=\S+\s+user=(\S+)/i.exec(text)?.[1]
    ?? null;
  const service = /pam_(\w+)/i.exec(text)?.[1] ?? null;
  return { user, service, raw: text.trim() };
}

export function validatePamStackSafety(stack) {
  const issues = [];
  const entries = stack?.entries ?? [];
  const hasAuth = entries.some(e => e.type === 'auth');
  const nullok = entries.some(e => /nullok/.test(e.args?.join(' ') ?? ''));
  const includes = entries.filter(e => /pam_mkhomedir|pam_systemd/.test(e.module));
  if (!hasAuth) issues.push({ level: 'critical', msg: 'No auth stack entries' });
  if (nullok) issues.push({ level: 'warning', msg: 'nullok present — empty passwords may be accepted' });
  for (let i = 0; i < entries.length - 1; i += 1) {
    if (entries[i].type === 'account' && entries[i + 1].type === 'auth') {
      issues.push({ level: 'info', msg: 'account before auth — verify ordering intent' });
    }
  }
  return { issues, includes: includes.length };
}

export function parseFaillockOutput(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/when|failures/i.test(line)) continue;
    const user = /^(\S+):/.exec(line.trim())?.[1];
    if (user) rows.push({ user, raw: line.trim() });
  }
  return rows;
}

export function analyzePasswordPolicy(loginDefs = '', pwquality = '') {
  const defs = parseKeyValueFile(loginDefs, { sep: '\t' });
  const hints = [];
  if (Number.parseInt(defs.PASS_MAX_DAYS ?? '99999', 10) > 365) {
    hints.push('PASS_MAX_DAYS exceeds 365 — passwords may never rotate');
  }
  if (Number.parseInt(defs.PASS_MIN_LEN ?? '5', 10) < 12) {
    hints.push('PASS_MIN_LEN below 12 — consider stronger minimum');
  }
  const hasPwquality = /minlen|dcredit|ucredit/i.test(pwquality);
  return { defs, hasPwquality, hints };
}

export function parseLimitsConf(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const cols = t.split(/\s+/);
    if (cols.length < 4) continue;
    rows.push({ domain: cols[0], type: cols[1], item: cols[2], value: cols[3] });
  }
  return rows;
}

export function scoreSshdConfig(lines = []) {
  const cfg = {};
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const [key, ...rest] = t.split(/\s+/);
    cfg[key.toLowerCase()] = rest.join(' ');
  }
  const score = 100;
  const findings = [];
  const permitRoot = (cfg.permitrootlogin ?? 'prohibit-password').toLowerCase();
  if (permitRoot === 'yes') findings.push({ key: 'PermitRootLogin', severity: 'high', msg: 'Root login permitted' });
  if ((cfg.passwordauthentication ?? 'yes').toLowerCase() === 'yes') {
    findings.push({ key: 'PasswordAuthentication', severity: 'medium', msg: 'Password auth enabled' });
  }
  if (!cfg.ciphers && !cfg.macs) findings.push({ key: 'Crypto', severity: 'low', msg: 'No explicit cipher/MAC hardening' });
  const computed = Math.max(0, score - findings.length * 12);
  return { score: computed, findings, cfg };
}

export function parseSshAuditEvents(lines = []) {
  const events = [];
  for (const line of lines) {
    if (!/sshd|Accepted|Failed|Invalid user/i.test(line)) continue;
    const type = /Accepted/.test(line) ? 'accepted'
      : /Failed password/.test(line) ? 'failed'
        : /Invalid user/.test(line) ? 'invalid' : 'other';
    const user = /for (\S+)/.exec(line)?.[1] ?? null;
    events.push({ type, user, raw: line.trim() });
  }
  const failed = events.filter(e => e.type === 'failed').length;
  return { events: events.slice(-50), failed, total: events.length };
}

export function mapProxyJumpConfig(text) {
  const hosts = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const host = /^\s*Host\s+(\S+)/i.exec(line);
    if (host) {
      if (current) hosts.push(current);
      current = { name: host[1], proxyJump: null, proxyCommand: null };
    }
    const jump = /^\s*ProxyJump\s+(.+)/i.exec(line);
    if (jump && current) current.proxyJump = jump[1].trim();
    const cmd = /^\s*ProxyCommand\s+(.+)/i.exec(line);
    if (cmd && current) current.proxyCommand = cmd[1].trim();
  }
  if (current) hosts.push(current);
  return hosts.filter(h => h.proxyJump || h.proxyCommand);
}

async function listPamServices() {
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

export async function checkSssdHealth() {
  const active = await cmd('systemctl', ['is-active', 'sssd']);
  const sssctl = await cmd('sssctl', ['domain-list']);
  const available = active != null || sssctl != null;
  const healthy = active?.trim() === 'active';
  return {
    available,
    features: {
      27: makeFeature(
        available ? (healthy ? 'ok' : 'warning') : 'unavailable',
        { active: active?.trim(), domains: (sssctl ?? '').trim().split('\n').filter(Boolean) },
        healthy ? 'SSSD active' : 'SSSD not active or not installed',
        !healthy && available ? ['Verify sssd.conf and join state for enterprise auth'] : [],
      ),
    },
  };
}

export async function scoreSshConfig() {
  const text = await readSys(SSHD_CFG);
  const lines = (text ?? '').split('\n');
  const scored = scoreSshdConfig(lines);
  const effective = await cmd('sshd', ['-T']);
  const ciphers = /^\s*ciphers\s+(.+)/im.exec(effective ?? '')?.[1] ?? null;
  const available = text != null || effective != null;
  return {
    available,
    features: {
      28: makeFeature(
        available ? (scored.score < 70 ? 'warning' : 'ok') : 'unavailable',
        scored,
        `sshd_config score: ${scored.score}/100 (${scored.findings.length} findings)`,
        scored.findings.map(f => f.msg),
      ),
      33: makeFeature(
        available ? 'info' : 'unavailable',
        { hostKeyAlgorithms: /hostkeyalgorithms\s+(.+)/i.exec(effective ?? '')?.[1] ?? null },
        'SSH host key algorithm posture from sshd -T',
        [],
      ),
      35: makeFeature(
        ciphers ? 'ok' : 'unavailable',
        { ciphers, macs: /^\s*macs\s+(.+)/im.exec(effective ?? '')?.[1] ?? null },
        ciphers ? 'Effective cipher/MAC list captured' : 'Could not read sshd -T',
        [],
      ),
    },
  };
}

export async function inventorySshKeys() {
  const home = os.homedir();
  const sshDir = path.join(home, '.ssh');
  const keys = [];
  try {
    const files = await fs.readdir(sshDir);
    for (const f of files) {
      if (!f.endsWith('.pub') && f !== 'authorized_keys' && f !== 'known_hosts') continue;
      const st = await fs.stat(path.join(sshDir, f));
      keys.push({ name: f, size: st.size, mode: (st.mode & 0o777).toString(8) });
    }
  } catch {
    /* no .ssh */
  }
  const available = true;
  return {
    available,
    features: {
      29: makeFeature(
        'ok',
        { keys, sshDir },
        `${keys.length} SSH key/artifact files inventoried`,
        keys.some(k => k.name === 'authorized_keys' && k.mode !== '600')
          ? ['chmod 600 authorized_keys']
          : [],
      ),
    },
  };
}

export async function tuneFail2ban() {
  const status = await cmd('fail2ban-client', ['status']);
  const sshJail = await cmd('fail2ban-client', ['status', 'sshd']);
  const available = status != null;
  return {
    available,
    features: {
      30: makeFeature(
        available ? 'ok' : 'unavailable',
        { status: status?.trim().slice(0, 500), sshd: sshJail?.trim().slice(0, 500) },
        available ? 'Fail2ban status captured' : 'fail2ban not installed',
        !available ? ['Consider fail2ban for SSH brute-force protection'] : [],
      ),
    },
  };
}

export async function parseSshAuditLog() {
  const journal = await cmd('journalctl', ['-u', 'ssh', '-u', 'sshd', '--no-pager', '-n', '400', '--output=cat'], 12_000)
    ?? await cmd('journalctl', ['--no-pager', '-n', '400', '--output=cat', '-g', 'sshd'], 12_000);
  const parsed = parseSshAuditEvents((journal ?? '').split('\n'));
  const available = journal != null;
  return {
    available,
    features: {
      31: makeFeature(
        parsed.failed > 20 ? 'warning' : 'ok',
        parsed,
        `${parsed.total} SSH events; ${parsed.failed} failed attempts in sample`,
        parsed.failed > 20 ? ['Review auth logs and consider fail2ban or key-only auth'] : [],
      ),
    },
  };
}

export async function mapProxyJumpTopology() {
  const userCfg = await readSys(path.join(os.homedir(), '.ssh', 'config'));
  const systemCfg = await readSys('/etc/ssh/ssh_config');
  const hosts = [
    ...mapProxyJumpConfig(userCfg ?? ''),
    ...mapProxyJumpConfig(systemCfg ?? ''),
  ];
  const available = userCfg != null || systemCfg != null;
  return {
    available,
    features: {
      32: makeFeature(
        available ? 'ok' : 'unavailable',
        { hosts },
        `${hosts.length} ProxyJump/ProxyCommand host stanzas`,
        hosts.length ? ['Validate bastion hop credentials and host key pinning'] : [],
      ),
    },
  };
}

export async function collectPamSshIntelligence() {
  const parts = await Promise.all([
    visualizePamStacks(), parsePamDenials(), validatePamSafety(), faillockStatus(),
    auditPasswordPolicy(), inspectSessionLimits(), checkSssdHealth(), scoreSshConfig(),
    inventorySshKeys(), tuneFail2ban(), parseSshAuditLog(), mapProxyJumpTopology(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}