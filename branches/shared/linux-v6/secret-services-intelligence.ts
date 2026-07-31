// secret-services intelligence — features 161–170.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectSecretServicesIntelligence() {
  try {
  const secret = await cmd('busctl', ['status', 'org.freedesktop.secrets'], 4_000);
  const kwallet = await cmd('busctl', ['status', 'org.kde.kwalletd5'], 3_000)
    || await cmd('busctl', ['status', 'org.kde.kwalletd6'], 3_000);
  const keys = await cmd('keyctl', ['show'], 4_000);
  const whichSecret = await cmd('which', ['secret-tool'], 2_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[161] = makeFeature(secret || kwallet ? 'ok' : 'info',
    { secretService: Boolean(secret), kwallet: Boolean(kwallet), secretTool: Boolean(whichSecret) },
    secret || kwallet ? 'Secret-service backend inspector: implementation present' : 'No secret service on bus', []);
  features[162] = guidanceFeature('info', {}, 'Locked keyring detector — repeated credential prompts (guidance)', []);
  features[163] = guidanceFeature('info', {}, 'Orphaned secret finder (guidance)', []);
  features[164] = guidanceFeature('info', {}, 'Keyring unlock path tester — PAM automatic unlock (guidance)', []);
  features[165] = guidanceFeature('info', {}, 'Secret access timeline (guidance)', []);
  features[166] = guidanceFeature('info', {}, 'Duplicate credential cleaner (guidance)', []);
  features[167] = guidanceFeature('info', {}, 'Keyring migration assistant (guidance)', []);
  features[168] = makeFeature(keys ? 'ok' : 'info',
    { keyring: (keys ?? '').slice(0, 800) },
    keys ? 'Session keyring explorer via keyctl show' : 'keyctl unavailable', []);
  features[169] = guidanceFeature('info', {}, 'Credential storage policy auditor — plaintext flags (guidance)', []);
  features[170] = guidanceFeature('info', {}, 'Keyring backup readiness check (guidance)', []);
  return { available: Boolean(secret || kwallet || keys), features };
  } catch {
    return emptyCollector();
  }
}
