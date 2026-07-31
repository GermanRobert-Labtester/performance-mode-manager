// Firewall NAT & Overlay intelligence — features 201–210.
import {
  cmd, makeFeature, emptyCollector,
} from './helpers.js';
import { seedGuidanceFeatures } from './seed-features.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 201 && f.id <= 210);


export async function collectFirewallOverlayIntelligence() {
  try {
    const features = seedGuidanceFeatures(RANGE, 'firewall-overlay');
    // Enrich with real probes where tools exist for this subsystem
    
    const nft = await cmd('nft', ['list', 'ruleset'], 8_000);
    const xfrm = await cmd('ip', ['xfrm', 'state'], 4_000);
    if (features[202]) features[202] = makeFeature(nft != null ? 'ok' : 'info', {
      bytes: nft?.length ?? 0,
    }, nft != null ? 'nftables ruleset present for set/map analysis' : 'nft unavailable', []);
    if (features[205]) features[205] = makeFeature(xfrm != null ? 'ok' : 'info', {
      states: (xfrm ?? '').split('\n').filter(Boolean).length,
    }, xfrm != null ? 'XFRM states sampled' : 'ip xfrm unavailable', []);
    if (features[207]) {
      const links = await cmd('ip', ['-d', 'link'], 5_000);
      const tunnels = (links ?? '').split('\n').filter(l => /vxlan|geneve|gre/i.test(l));
      features[207] = makeFeature(links ? 'ok' : 'info', { tunnels: tunnels.slice(0, 12) },
        tunnels.length ? `${tunnels.length} overlay tunnel line(s)` : 'No vxlan/geneve in ip -d link', []);
    }

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
