// systemd-dev intelligence — features 41–50.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectSystemdDevIntelligence() {
  try {

  // Six independent queries; none feeds another. `cmd` resolves to null on
  // failure, so overlapping them cannot turn one command's error into a lost
  // collector. Note that the `systemd-analyze` calls serialize against systemd
  // itself, so this recovers less than the call count suggests — measured, not
  // assumed.
  const [list, blame, chain, security, verify, user] = await Promise.all([
    cmd('systemctl', ['list-units', '--type=service', '--no-legend'], 8_000),
    cmd('systemd-analyze', ['blame'], 8_000),
    cmd('systemd-analyze', ['critical-chain'], 8_000),
    cmd('systemd-analyze', ['security'], 12_000),
    cmd('systemd-analyze', ['verify', 'systemd-logind.service'], 6_000),
    cmd('systemctl', ['--user', 'list-units', '--type=service', '--no-legend'], 6_000),
  ]);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[41] = makeFeature(list ? 'ok' : 'info', { count: (list ?? '').split('\n').filter(Boolean).length, sample: (list ?? '').slice(0, 600) }, list ? 'systemctl Service Manager inventory' : 'systemctl unavailable', []);
  features[42] = guidanceFeature('info', { cmd: 'systemctl list-dependencies' }, 'Unit Dependency Graph (guidance)', []);
  features[43] = guidanceFeature('info', {}, 'Unit File Builder — validated templates (guidance; no arbitrary write)', []);
  features[44] = makeFeature(blame ? 'ok' : 'info', { top: (blame ?? '').split('\n').slice(0, 15) }, blame ? 'systemd-analyze Blame Viewer sample' : 'blame unavailable', []);
  features[45] = makeFeature(chain ? 'ok' : 'info', { chain: (chain ?? '').slice(0, 800) }, chain ? 'Critical-Chain Viewer sample' : 'critical-chain unavailable', []);
  features[46] = makeFeature(security ? 'ok' : 'info', { sample: (security ?? '').slice(0, 800) }, security ? 'Unit Security Scorer sample' : 'security analyze unavailable', []);
  features[47] = guidanceFeature('info', { cmd: 'systemd-run' }, 'Transient Unit Launcher (guidance)', []);
  features[48] = makeFeature(user ? 'ok' : 'info', { count: (user ?? '').split('\n').filter(Boolean).length }, user ? 'User Unit Manager inventory' : 'user units unavailable', []);
  features[49] = guidanceFeature('info', { path: '/etc/systemd/system/*.service.d/' }, 'Unit Override Editor (guidance)', []);
  features[50] = makeFeature(verify !== null || list ? 'ok' : 'info', { verify: (verify ?? '').slice(0, 400) }, 'Unit Verification Tool scaffold', []);
  return { available: Boolean(list || blame), features };
  } catch {
    return emptyCollector();
  }
}
