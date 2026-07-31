// net-diag intelligence — features 121–130.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectNetDiagIntelligence() {
  try {

  const ip = await cmd('ip', ['-br', 'a'], 4_000);
  const ss = await cmd('ss', ['-tunap'], 6_000);
  const nstat = await cmd('nstat', ['-az'], 5_000);
  const ethtool = await cmd('which', ['ethtool'], 1500);
  const nft = await cmd('nft', ['list', 'ruleset'], 6_000);
  const conn = await cmd('conntrack', ['-L'], 5_000);
  const tcpdump = await cmd('which', ['tcpdump'], 1500);
  const wireshark = await cmd('which', ['wireshark'], 1500) || await cmd('which', ['tshark'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[121] = makeFeature(ip ? 'ok' : 'info', { sample: (ip ?? '').slice(0, 600) }, ip ? 'iproute2 Frontend inventory' : 'ip unavailable', []);
  features[122] = makeFeature(ss ? 'ok' : 'info', { lines: (ss ?? '').split('\n').length, sample: (ss ?? '').slice(0, 600) }, ss ? 'ss Socket Explorer sample' : 'ss unavailable', []);
  features[123] = makeFeature(nstat ? 'ok' : 'info', { sample: (nstat ?? '').slice(0, 500) }, nstat ? 'nstat Counter Dashboard sample' : 'nstat unavailable', []);
  features[124] = guidanceFeature('info', {}, 'tc Traffic-Control Builder (guidance mutator)', []);
  features[125] = guidanceFeature('info', { cmd: 'ip netns' }, 'Network Namespace Lab (guidance)', []);
  features[126] = makeFeature(ethtool ? 'ok' : 'info', { present: Boolean(ethtool) }, 'ethtool Inspector readiness', []);
  features[127] = makeFeature(nft != null ? 'ok' : 'info', { sample: (nft ?? '').slice(0, 500) }, nft != null ? 'nftables Rule Builder base' : 'nft unavailable', []);
  features[128] = makeFeature(conn != null ? 'ok' : 'info', { sample: (conn ?? '').slice(0, 400) }, conn != null ? 'conntrack Table Viewer sample' : 'conntrack unavailable', []);
  features[129] = makeFeature(tcpdump ? 'ok' : 'info', { present: Boolean(tcpdump) }, 'tcpdump Capture Builder readiness', []);
  features[130] = makeFeature(wireshark ? 'ok' : 'info', { present: Boolean(wireshark) }, 'Wireshark Session Launcher readiness', []);
  return { available: Boolean(ip || ss), features };
  } catch {
    return emptyCollector();
  }
}
