// TLS certificate lifecycle — features 43–52.
// Async collectors extracted from tls-lifecycle-intelligence.ts.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, makeFeature,
} from './helpers.js';
import {
  parseOpensslX509,
  expiryUrgency,
  parseCertbotCertificates,
  CERT_SCAN_DIRS,
} from './tls-lifecycle-pure.js';
import type { ParsedCertificate } from './tls-lifecycle-pure.js';

type FoundCert = { readonly path: string } & ParsedCertificate;

async function parseCertFile(filePath: string, timeout = 3_000): Promise<FoundCert | null> {
  const text = await cmd('openssl', ['x509', '-in', filePath, '-noout', '-subject', '-issuer', '-dates'], timeout);
  if (!text || !/subject=/i.test(text)) return null;
  return { path: filePath, ...parseOpensslX509(text) };
}

async function scanLetsEncryptDir(full: string, found: FoundCert[]): Promise<void> {
  const leaf = path.join(full, 'fullchain.pem');
  try {
    await fs.access(leaf);
    const cert = await parseCertFile(leaf, 4_000);
    if (cert) found.push(cert);
  } catch {
    /* skip */
  }
}

async function scanCertEntry(dir: string, ent: { name: string; isDirectory(): boolean }, found: FoundCert[]): Promise<void> {
  const full = path.join(dir, ent.name);
  if (ent.isDirectory() && dir.includes('letsencrypt')) {
    await scanLetsEncryptDir(full, found);
    return;
  }
  if (!/\.(pem|crt|cer)$/i.test(ent.name)) return;
  if (/ca-bundle|ca-certificates|README/i.test(ent.name)) return;
  const cert = await parseCertFile(full);
  if (cert) found.push(cert);
}

async function scanCertDir(dir: string, found: FoundCert[]): Promise<void> {
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries.slice(0, 30)) {
    await scanCertEntry(dir, ent, found);
    if (found.length >= 40) break;
  }
}

export async function inventoryCerts() {
  const found: FoundCert[] = [];
  for (const dir of CERT_SCAN_DIRS) {
    await scanCertDir(dir, found);
    if (found.length >= 40) break;
  }

  const withUrgency = found.map(c => ({
    ...c,
    urgency: expiryUrgency(c.daysRemaining),
  }));
  const expiring = withUrgency.filter(c => ['expired', 'critical', 'high', 'elevated', 'watch'].includes(c.urgency));
  const urgent = expiring.some(c => ['expired', 'critical', 'high'].includes(c.urgency));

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
        urgent ? 'warning' : 'ok',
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

export async function certbotPanel() {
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

export {
  keyExposure,
  chainSample,
} from './tls-lifecycle-collectors-part2.js';
