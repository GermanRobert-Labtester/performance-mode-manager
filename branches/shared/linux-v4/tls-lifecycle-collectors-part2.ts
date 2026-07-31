// TLS lifecycle collectors (part 2).
import fs from 'fs/promises';
import {
  cmd, makeFeature,
} from './helpers.js';
import {
  keyPermissionRisk,
} from './tls-lifecycle-pure.js';

export async function keyExposure() {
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
export async function chainSample() {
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

