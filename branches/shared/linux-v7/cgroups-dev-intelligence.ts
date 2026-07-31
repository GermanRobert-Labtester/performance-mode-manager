// cgroups-dev intelligence — features 81–90.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectCgroupsDevIntelligence() {
  try {

  const tree = await cmd('sh', ['-c', 'ls /sys/fs/cgroup 2>/dev/null | head -40'], 3_000);
  const controllers = await cmd('cat', ['/sys/fs/cgroup/cgroup.controllers'], 2_000);
  const self = await cmd('cat', ['/proc/self/cgroup'], 2_000);
  const slices = await cmd('systemctl', ['list-units', '--type=slice', '--no-legend'], 6_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[81] = makeFeature(tree || controllers ? 'ok' : 'info', { controllers: (controllers ?? '').trim(), top: (tree ?? '').split('\n').slice(0, 20) }, controllers ? 'cgroup v2 Tree Viewer root' : 'cgroup fs unavailable', []);
  features[82] = guidanceFeature('info', { file: 'cpu.max' }, 'CPU Limit Editor (guidance mutator)', []);
  features[83] = guidanceFeature('info', { file: 'memory.max' }, 'Memory Limit Editor (guidance mutator)', []);
  features[84] = guidanceFeature('info', { file: 'io.weight' }, 'I/O Weight Manager (guidance mutator)', []);
  features[85] = guidanceFeature('info', { file: 'pids.max' }, 'PIDs Limit Editor (guidance mutator)', []);
  features[86] = guidanceFeature('info', { file: 'cpu.pressure/memory.pressure/io.pressure' }, 'Resource Pressure Monitor (guidance)', []);
  features[87] = makeFeature(self ? 'ok' : 'info', { self: (self ?? '').trim() }, self ? 'Process-to-Cgroup Mapper sample (/proc/self/cgroup)' : 'cgroup path missing', []);
  features[88] = guidanceFeature('info', {}, 'Cgroup Migration Tool (guidance; elevated)', []);
  features[89] = makeFeature(slices ? 'ok' : 'info', { slices: (slices ?? '').slice(0, 600) }, slices ? 'systemd Slice Editor inventory' : 'no slices', []);
  features[90] = guidanceFeature('info', {}, 'Cgroup Event Recorder (guidance)', []);
  return { available: Boolean(controllers || self || slices), features };
  } catch {
    return emptyCollector();
  }
}
