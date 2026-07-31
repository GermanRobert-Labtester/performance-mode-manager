// net-advanced intelligence — features 131–140.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectNetAdvancedIntelligence() {
  try {

  const bpfNet = await cmd('bpftool', ['net', 'show'], 5_000);
  const bridge = await cmd('bridge', ['link'], 4_000);
  const wg = await cmd('wg', ['show'], 4_000);
  const mptcp = await cmd('ip', ['mptcp', 'endpoint', 'show'], 4_000);
  const tun = await cmd('sh', ['-c', 'ls /sys/class/net | grep -E "tun|tap|wg|veth" | head -20'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[131] = guidanceFeature('info', {}, 'XDP Program Manager (guidance; elevated attach)', []);
  features[132] = makeFeature(bpfNet != null ? 'ok' : 'info', { sample: (bpfNet ?? '').slice(0, 600) }, bpfNet != null ? 'bpftool net Viewer sample' : 'bpftool net unavailable', []);
  features[133] = makeFeature(bridge != null ? 'ok' : 'info', { sample: (bridge ?? '').slice(0, 500) }, bridge != null ? 'Bridge Topology Viewer sample' : 'bridge cmd unavailable', []);
  features[134] = guidanceFeature('info', { cmd: 'ip link add type veth' }, 'Veth Pair Builder (guidance)', []);
  features[135] = makeFeature(tun ? 'ok' : 'info', { devices: (tun ?? '').trim() }, 'TUN/TAP Device Manager inventory', []);
  features[136] = makeFeature(wg != null ? 'ok' : 'info', { sample: (wg ?? '').slice(0, 600) }, wg != null ? 'WireGuard Status Panel sample' : 'wg unavailable', []);
  features[137] = makeFeature(mptcp != null ? 'ok' : 'info', { sample: (mptcp ?? '').slice(0, 400) }, mptcp != null ? 'MPTCP Diagnostics sample' : 'mptcp endpoints unavailable', []);
  features[138] = guidanceFeature('info', {}, 'Netlink Message Inspector (guidance)', []);
  features[139] = guidanceFeature('info', { cmd: 'dropwatch' }, 'Dropwatch Integration (guidance)', []);
  features[140] = guidanceFeature('info', {}, 'XDP Tracepoint Analyzer (guidance)', []);
  return { available: Boolean(bpfNet || bridge || wg || tun), features };
  } catch {
    return emptyCollector();
  }
}
