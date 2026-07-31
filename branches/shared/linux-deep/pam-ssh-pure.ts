// PAM / SSH intelligence — features 21–36.
// Pure + shared decls (async collectors live in pam-ssh-intelligence.ts).

import { parseKeyValueFile } from './helpers.js';

export const PAM_DIR = '/etc/pam.d';
export const SSHD_CFG = '/etc/ssh/sshd_config';

export interface PamEntry {
  readonly type: string;
  readonly control: string;
  readonly module: string;
  readonly args: string[];
  readonly raw: string;
}
export interface PamStack {
  readonly service: string;
  readonly entries: PamEntry[];
}

export function parsePamStack(text: unknown, serviceName = 'unknown'): PamStack {
  const entries: PamEntry[] = [];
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

export function parsePamDenialLine(line: unknown) {
  const text = String(line ?? '');
  if (!/pam_|authentication failure|account.*failed/i.test(text)) return null;
  const user = /for user\s+(\S+)/i.exec(text)?.[1]
    ?? /rhost=\S+\s+user=(\S+)/i.exec(text)?.[1]
    ?? null;
  const service = /pam_(\w+)/i.exec(text)?.[1] ?? null;
  return { user, service, raw: text.trim() };
}

export function validatePamStackSafety(stack: PamStack | null | undefined) {
  const issues: Array<{ readonly level: string; readonly msg: string }> = [];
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

export function parseFaillockOutput(text: unknown) {
  const rows: Array<{ readonly user: string; readonly raw: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/when|failures/i.test(line)) continue;
    const user = /^(\S+):/.exec(line.trim())?.[1];
    if (user) rows.push({ user, raw: line.trim() });
  }
  return rows;
}

export function analyzePasswordPolicy(loginDefs = '', pwquality = '') {
  const defs = parseKeyValueFile(loginDefs, { sep: '\t' });
  const hints: string[] = [];
  if (Number.parseInt(defs.PASS_MAX_DAYS ?? '99999', 10) > 365) {
    hints.push('PASS_MAX_DAYS exceeds 365 — passwords may never rotate');
  }
  if (Number.parseInt(defs.PASS_MIN_LEN ?? '5', 10) < 12) {
    hints.push('PASS_MIN_LEN below 12 — consider stronger minimum');
  }
  const hasPwquality = /minlen|dcredit|ucredit/i.test(pwquality);
  return { defs, hasPwquality, hints };
}

export {
  parseLimitsConf,
  scoreSshdConfig,
  parseSshAuditEvents,
  mapProxyJumpConfig,
} from './pam-ssh-pure-part2.js';
