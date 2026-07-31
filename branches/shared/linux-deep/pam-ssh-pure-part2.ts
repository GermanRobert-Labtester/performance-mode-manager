// PAM / SSH pure helpers (part 2) — limits, sshd scoring, audit, proxy jump.
import { parseKeyValueFile } from './helpers.js';

export function parseLimitsConf(text: unknown) {
  const rows: Array<{ readonly domain: string; readonly type: string; readonly item: string; readonly value: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const cols = t.split(/\s+/);
    if (cols.length < 4) continue;
    rows.push({ domain: cols[0], type: cols[1], item: cols[2], value: cols[3] });
  }
  return rows;
}

export function scoreSshdConfig(lines: readonly string[] = []) {
  const cfg: Record<string, string> = {};
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const [key, ...rest] = t.split(/\s+/);
    cfg[key.toLowerCase()] = rest.join(' ');
  }
  const score = 100;
  const findings: Array<{ readonly key: string; readonly severity: string; readonly msg: string }> = [];
  const permitRoot = (cfg.permitrootlogin ?? 'prohibit-password').toLowerCase();
  if (permitRoot === 'yes') findings.push({ key: 'PermitRootLogin', severity: 'high', msg: 'Root login permitted' });
  if ((cfg.passwordauthentication ?? 'yes').toLowerCase() === 'yes') {
    findings.push({ key: 'PasswordAuthentication', severity: 'medium', msg: 'Password auth enabled' });
  }
  if (!cfg.ciphers && !cfg.macs) findings.push({ key: 'Crypto', severity: 'low', msg: 'No explicit cipher/MAC hardening' });
  const computed = Math.max(0, score - findings.length * 12);
  return { score: computed, findings, cfg };
}

export function parseSshAuditEvents(lines: readonly string[] = []) {
  const events: Array<{ readonly type: string; readonly user: string | null; readonly raw: string }> = [];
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

export function mapProxyJumpConfig(text: unknown) {
  interface SshHost {
    readonly name: string;
    proxyJump: string | null;
    proxyCommand: string | null;
  }
  const hosts: SshHost[] = [];
  let current: SshHost | null = null;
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

