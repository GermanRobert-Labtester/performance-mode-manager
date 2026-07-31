// TLS certificate lifecycle — features 43–52.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import {
  parseOpensslX509,
  expiryUrgency,
  parseCertbotCertificates,
  keyPermissionRisk,
  CERT_SCAN_DIRS,
} from './tls-lifecycle-pure.js';
import type { ParsedCertificate } from './tls-lifecycle-pure.js';
export * from './tls-lifecycle-pure.js';
import {
  inventoryCerts,
  certbotPanel,
  keyExposure,
  chainSample,
} from './tls-lifecycle-collectors.js';
export {
  inventoryCerts,
  certbotPanel,
  keyExposure,
  chainSample,
} from './tls-lifecycle-collectors.js';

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

