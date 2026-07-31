// Kernel Keyrings intelligence — features 31–40.
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectKeyringsIntelligence() {
  try {
    
    const keys = await readSys('/proc/keys');
    const keyUsers = await readSys('/proc/key-users');
    const keyctl = await cmd('keyctl', ['show'], 4_000);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[31] = makeFeature(keys || keyctl ? 'ok' : 'info', {
      keyLines: (keys ?? '').split('\n').filter(Boolean).length,
      keyctl: keyctl?.slice(0, 600) ?? null,
    }, keys || keyctl ? 'Kernel keyring topology sample available' : 'No keyring data', []);
    features[32] = guidanceFeature('info', {}, 'Key expiry and revocation timeline (guidance)', []);
    features[33] = makeFeature(keyUsers != null ? 'ok' : 'info', { users: keyUsers?.slice(0, 400) ?? null },
      keyUsers ? 'Key user quotas sampled' : 'No /proc/key-users', []);
    features[34] = guidanceFeature('info', { cmd: 'keyctl persistent' }, 'Persistent keyring migration advisor (guidance)', []);
    {
      const hasCreds = Boolean(await cmd('which', ['systemd-creds'], 2_000));
      features[35] = makeFeature(hasCreds ? 'ok' : 'info', { systemdCreds: hasCreds },
        hasCreds ? 'systemd-creds present for credential delivery builder' : 'systemd-creds not installed', []);
    }
    features[36] = guidanceFeature('info', {}, 'Encrypted service credential rotation (guidance)', []);
    features[37] = guidanceFeature('info', {}, 'Service credential exposure validator (guidance)', []);
    features[38] = makeFeature(keyUsers != null ? 'ok' : 'info', { raw: keyUsers?.slice(0, 400) },
      keyUsers ? 'Keyutils quota pressure monitor ready' : 'Quota data unavailable', []);
    features[39] = guidanceFeature('info', { bus: 'org.freedesktop.secrets' }, 'Secret service provider conflict detector (guidance)', []);
    features[40] = guidanceFeature('info', {}, 'Desktop secret collection lock monitor (guidance)', []);
    return { available: Boolean(keys || keyUsers || keyctl), features };

  } catch {
    return emptyCollector();
  }
}
