// TLS certificate lifecycle — features 43–52.

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

const CERT_SCAN_DIRS = Object.freeze([
  '/etc/ssl/certs',
  '/etc/pki/tls/certs',
  '/etc/letsencrypt/live',
  '/etc/nginx/ssl',
  '/etc/httpd/conf',
  '/etc/apache2/ssl',
]);

export function parseOpensslX509(text = {}) {
  // Accept either pre-parsed object or openssl -noout text lines
  if (text && typeof text === 'object' && !Array.isArray(text) && text.subject !== undefined) {
    return text;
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

export function expiryUrgency(daysRemaining) {
  if (daysRemaining == null) return 'unknown';
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining <= 1) return 'critical';
  if (daysRemaining <= 7) return 'high';
  if (daysRemaining <= 14) return 'elevated';
  if (daysRemaining <= 30) return 'watch';
  return 'ok';
}

export function parseCertbotCertificates(text = '') {
  const certs = [];
  let cur = null;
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

export function keyPermissionRisk(mode) {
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

async function inventoryCerts() {
  const found = [];
  for (const dir of CERT_SCAN_DIRS) {
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries.slice(0, 30)) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory() && dir.includes('letsencrypt')) {
        const leaf = path.join(full, 'fullchain.pem');
        try {
          await fs.access(leaf);
          const text = await cmd('openssl', ['x509', '-in', leaf, '-noout', '-subject', '-issuer', '-dates'], 4_000);
          if (text) found.push({ path: leaf, ...parseOpensslX509(text) });
        } catch {
          /* skip */
        }
        continue;
      }
      if (!/\.(pem|crt|cer)$/i.test(ent.name)) continue;
      if (/ca-bundle|ca-certificates|README/i.test(ent.name)) continue;
      const text = await cmd('openssl', ['x509', '-in', full, '-noout', '-subject', '-issuer', '-dates'], 3_000);
      if (text && /subject=/i.test(text)) {
        found.push({ path: full, ...parseOpensslX509(text) });
      }
      if (found.length >= 40) break;
    }
    if (found.length >= 40) break;
  }

  const withUrgency = found.map(c => ({
    ...c,
    urgency: expiryUrgency(c.daysRemaining),
  }));
  const expiring = withUrgency.filter(c => ['expired', 'critical', 'high', 'elevated', 'watch'].includes(c.urgency));

  return {
    available: true,
    features: {
      43: makeFeature(
        found.length ? 'ok' : 'info',
        { certificates: withUrgency.slice(0, 40), scannedDirs: CERT_SCAN_DIRS },
        found.length
          ? `Certificate inventory: ${found.length} leaf/chain file(s) parsed`
          : 'No parseable certificates in common paths',
        [],
      ),
      44: makeFeature(
        expiring.some(c => ['expired', 'critical', 'high'].includes(c.urgency)) ? 'warning' : 'ok',
        {
          thresholds: [30, 14, 7, 1],
          alerts: expiring.slice(0, 20),
        },
        expiring.length
          ? `Expiry engine: ${expiring.length} cert(s) within watch windows`
          : 'No certificates within 30-day alert windows',
        expiring.slice(0, 3).map(c => `Renew ${c.subject ?? c.path} (${c.daysRemaining}d)`),
      ),
    },
  };
}

async function certbotPanel() {
  const text = await cmd('certbot', ['certificates'], 12_000);
  const certs = parseCertbotCertificates(text ?? '');
  return {
    available: text != null,
    features: {
      45: makeFeature(
        text == null ? 'unavailable' : certs.length ? 'ok' : 'info',
        { certificates: certs },
        text == null
          ? 'certbot not installed'
          : `${certs.length} certbot-managed certificate(s)`,
        [],
      ),
    },
  };
}

async function keyExposure() {
  const findOut = await cmd('find', [
    '/etc/ssl', '/etc/pki', '/etc/letsencrypt', '/etc/nginx',
    '-type', 'f', '(', '-name', '*.key', '-o', '-name', '*privkey*.pem', ')',
  ], 10_000);
  const keys = [];
  for (const file of (findOut ?? '').split('\n').filter(Boolean).slice(0, 30)) {
    try {
      const st = await fs.stat(file);
      const risk = keyPermissionRisk(st.mode);
      keys.push({ path: file, ...risk });
    } catch {
      /* skip */
    }
  }
  const critical = keys.filter(k => k.level === 'critical' || k.worldReadable);
  return {
    available: true,
    features: {
      48: makeFeature(
        critical.length ? 'error' : keys.some(k => k.level === 'warning') ? 'warning' : 'ok',
        { keys: keys.slice(0, 30), critical: critical.length },
        critical.length
          ? `CRITICAL: ${critical.length} private key(s) world-readable or unsafe mode`
          : `${keys.length} private key file(s) audited under common TLS paths`,
        critical.slice(0, 3).map(k => `chmod 600 ${k.path}`),
      ),
    },
  };
}

async function chainSample() {
  // Validate system CA bundle presence
  const bundleCandidates = [
    '/etc/ssl/certs/ca-certificates.crt',
    '/etc/pki/tls/certs/ca-bundle.crt',
    '/etc/ssl/cert.pem',
  ];
  let bundle = null;
  for (const b of bundleCandidates) {
    try {
      await fs.access(b);
      bundle = b;
      break;
    } catch {
      /* next */
    }
  }
  return {
    available: Boolean(bundle),
    features: {
      47: makeFeature(
        bundle ? 'ok' : 'warning',
        {
          caBundle: bundle,
          verifyCmd: 'openssl verify -CAfile <bundle> <leaf.pem>',
          sClient: 'openssl s_client -connect host:443 -showcerts',
        },
        bundle
          ? `Chain validator ready (CA bundle ${bundle})`
          : 'No system CA bundle found for openssl verify',
        [],
      ),
    },
  };
}

export async function collectTlsLifecycleIntelligence() {
  try {
    const [inv, certbot, keys, chain] = await Promise.all([
      inventoryCerts(),
      certbotPanel(),
      keyExposure(),
      chainSample(),
    ]);

    const features = {
      ...inv.features,
      ...certbot.features,
      46: guidanceFeature(
        'info',
        {
          tools: ['certbot show_account', 'acme.sh --info', 'cert-manager CertificateRequest'],
          rotate: 'account key rotation is CA-specific; rate-limit aware',
        },
        'ACME account manager: list accounts across certbot/acme.sh/cert-manager (guidance)',
        ['certbot show_account; acme.sh --info; kubectl get clusterissuers'],
      ),
      ...chain.features,
      ...keys.features,
      49: guidanceFeature(
        'info',
        {
          api: 'https://crt.sh/?q=%25.example.com&output=json',
          alert: 'unexpected certificates may indicate mis-issuance',
        },
        'Certificate Transparency monitor via crt.sh (network query; opt-in)',
        ['Compare CT-issued SANs against inventory; alert on unknown issuers'],
      ),
      50: guidanceFeature(
        'info',
        {
          tools: ['testssl.sh', 'openssl s_client -tls1_2'],
          flags: ['SSLv3', 'TLS1.0', 'TLS1.1', 'RC4', '3DES', 'export ciphers'],
        },
        'TLS protocol & cipher auditor (testssl.sh recommended)',
        ['Disable TLS < 1.2; prefer TLS1.3 + AEAD cipher suites'],
      ),
      51: makeFeature(
        'info',
        {
          headers: ['Strict-Transport-Security', 'Expect-CT (deprecated)'],
          dane: 'dig TLSA _443._tcp.example.com',
          fingerprint: 'openssl x509 -fingerprint -sha256 -noout',
        },
        'Certificate pinning/HSTS/DANE inspector checklist',
        ['Prefer HSTS + modern cert automation over HPKP'],
      ),
      52: guidanceFeature(
        'info',
        {
          cmd: 'certbot renew --dry-run',
          verify: 'journal hooks + service reload within expected window',
        },
        'Automated renewal hook tester (dry-run guidance)',
        ['certbot renew --dry-run; confirm deploy-hook reloads nginx/httpd'],
      ),
    };

    return {
      available: inv.available || certbot.available || keys.available,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
