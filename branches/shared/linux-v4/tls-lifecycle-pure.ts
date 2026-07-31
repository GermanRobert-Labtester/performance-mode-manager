// TLS certificate lifecycle — features 43–52.
// Pure + shared decls (async collectors live in tls-lifecycle-intelligence.ts).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export const CERT_SCAN_DIRS = Object.freeze([
  '/etc/ssl/certs',
  '/etc/pki/tls/certs',
  '/etc/letsencrypt/live',
  '/etc/nginx/ssl',
  '/etc/httpd/conf',
  '/etc/apache2/ssl',
]);

export interface ParsedCertificate {
  readonly subject: string | null;
  readonly issuer: string | null;
  readonly notBefore: string | null;
  readonly notAfter: string | null;
  readonly daysRemaining: number | null;
}

export function parseOpensslX509(text: unknown = {}): ParsedCertificate {
  // Accept either pre-parsed object or openssl -noout text lines
  if (text && typeof text === 'object' && !Array.isArray(text) && Reflect.has(text, 'subject')) {
    const stringField = (key: string): string | null => {
      const value = Reflect.get(text, key);
      return typeof value === 'string' ? value : null;
    };
    const days = Reflect.get(text, 'daysRemaining');
    return {
      subject: stringField('subject'),
      issuer: stringField('issuer'),
      notBefore: stringField('notBefore'),
      notAfter: stringField('notAfter'),
      daysRemaining: typeof days === 'number' && Number.isFinite(days) ? days : null,
    };
  }
  const s = String(text ?? '');
  const subject = /subject\s*=\s*(.+)/i.exec(s)?.[1]?.trim() ?? null;
  const issuer = /issuer\s*=\s*(.+)/i.exec(s)?.[1]?.trim() ?? null;
  const notAfter = /notAfter\s*=\s*(.+)/i.exec(s)?.[1]?.trim()
    ?? /Not After\s*:\s*(.+)/i.exec(s)?.[1]?.trim()
    ?? null;
  const notBefore = /notBefore\s*=\s*(.+)/i.exec(s)?.[1]?.trim()
    ?? /Not Before\s*:\s*(.+)/i.exec(s)?.[1]?.trim()
    ?? null;
  let daysRemaining = null;
  if (notAfter) {
    const exp = Date.parse(notAfter);
    if (Number.isFinite(exp)) daysRemaining = Math.floor((exp - Date.now()) / 86_400_000);
  }
  return { subject, issuer, notBefore, notAfter, daysRemaining };
}

const URGENCY_THRESHOLDS: ReadonlyArray<readonly [number, string]> = [
  [1, 'critical'],
  [7, 'high'],
  [14, 'elevated'],
  [30, 'watch'],
];

export function expiryUrgency(daysRemaining: number | null | undefined) {
  if (daysRemaining == null) return 'unknown';
  if (daysRemaining < 0) return 'expired';
  for (const [limit, label] of URGENCY_THRESHOLDS) {
    if (daysRemaining <= limit) return label;
  }
  return 'ok';
}

export function parseCertbotCertificates(text = '') {
  interface CertbotCertificate {
    readonly name: string;
    domains: string[];
    expiry: string | null;
    path: string | null;
  }
  const certs: CertbotCertificate[] = [];
  let cur: CertbotCertificate | null = null;
  for (const line of String(text).split('\n')) {
    const name = /Certificate Name:\s*(.+)/i.exec(line)?.[1]?.trim();
    if (name) {
      if (cur) certs.push(cur);
      cur = { name, domains: [], expiry: null, path: null };
      continue;
    }
    if (!cur) continue;
    const domains = /Domains:\s*(.+)/i.exec(line)?.[1];
    if (domains) cur.domains = domains.split(/\s+/).filter(Boolean);
    const exp = /Expiry Date:\s*(.+)/i.exec(line)?.[1];
    if (exp) cur.expiry = exp.trim();
    const p = /Certificate Path:\s*(.+)/i.exec(line)?.[1];
    if (p) cur.path = p.trim();
  }
  if (cur) certs.push(cur);
  return certs;
}

export function keyPermissionRisk(mode: unknown) {
  const m = typeof mode === 'number' ? mode & 0o777 : Number.parseInt(String(mode), 8) & 0o777;
  if (!Number.isFinite(m)) return { ok: false, level: 'unknown', mode: null };
  const worldReadable = (m & 0o004) !== 0;
  const worldWritable = (m & 0o002) !== 0;
  const groupWritable = (m & 0o020) !== 0;
  const ok = m === 0o600 || m === 0o640 || m === 0o400 || m === 0o440;
  return {
    mode: m.toString(8).padStart(3, '0'),
    ok: ok && !worldReadable && !worldWritable,
    worldReadable,
    worldWritable,
    groupWritable,
    level: worldReadable || worldWritable ? 'critical' : ok ? 'ok' : 'warning',
  };
}

