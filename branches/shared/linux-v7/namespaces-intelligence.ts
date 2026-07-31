// namespaces intelligence — features 91–100.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectNamespacesIntelligence() {
  try {

  const lsns = await cmd('lsns', [], 5_000);
  const unshare = await cmd('which', ['unshare'], 1500);
  const nsenter = await cmd('which', ['nsenter'], 1500);
  const selfNs = await cmd('ls', ['-l', '/proc/self/ns'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[91] = makeFeature(lsns || selfNs ? 'ok' : 'info', { lsns: (lsns ?? '').slice(0, 800), self: (selfNs ?? '').slice(0, 400) }, lsns || selfNs ? 'Namespace Inventory sample' : 'ns listing unavailable', []);
  features[92] = makeFeature(lsns ? 'ok' : 'info', { sample: (lsns ?? '').slice(0, 800) }, lsns ? 'lsns Visualizer sample' : 'lsns missing', []);
  features[93] = guidanceFeature('info', { present: Boolean(unshare) }, 'unshare Command Builder (guidance)', []);
  features[94] = guidanceFeature('info', { present: Boolean(nsenter) }, 'nsenter Session Launcher (guidance)', []);
  features[95] = guidanceFeature('info', { path: '/proc/<pid>/uid_map' }, 'User Namespace Mapper (guidance)', []);
  features[96] = guidanceFeature('info', {}, 'Mount Namespace Diff (guidance)', []);
  features[97] = guidanceFeature('info', { cmd: 'ip netns' }, 'Network Namespace Manager (guidance)', []);
  features[98] = guidanceFeature('info', {}, 'PID Namespace Tree (guidance)', []);
  features[99] = makeFeature(lsns && (lsns.split('\n').length > 80) ? 'warning' : 'ok', { lines: (lsns ?? '').split('\n').length }, 'Namespace Leak Detector heuristic', []);
  features[100] = guidanceFeature('info', {}, 'Namespace Sandbox Template (guidance)', []);
  return { available: Boolean(lsns || selfNs || unshare), features };
  } catch {
    return emptyCollector();
  }
}
