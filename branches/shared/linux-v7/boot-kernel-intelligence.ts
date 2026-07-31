// boot-kernel intelligence — features 171–180.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectBootKernelIntelligence() {
  try {

  const dmesg = await cmd('dmesg', ['-T'], 5_000);
  const cmdline = await cmd('cat', ['/proc/cmdline'], 2_000);
  const sysctl = await cmd('sysctl', ['-a'], 8_000);
  const config = await cmd('sh', ['-c', 'zcat /proc/config.gz 2>/dev/null | head -5 || true'], 3_000);
  const lsmod = await cmd('lsmod', [], 4_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[171] = makeFeature(dmesg ? 'ok' : 'info', { lines: (dmesg ?? '').split('\n').length, sample: (dmesg ?? '').slice(0, 600) }, dmesg ? 'dmesg Timeline Viewer sample' : 'dmesg unavailable', []);
  features[172] = makeFeature(cmdline ? 'ok' : 'info', { cmdline: (cmdline ?? '').trim() }, cmdline ? 'Kernel Command-Line Editor base (read-only here)' : 'cmdline missing', []);
  features[173] = makeFeature(sysctl ? 'ok' : 'info', { count: (sysctl ?? '').split('\n').length }, sysctl ? 'sysctl Explorer inventory' : 'sysctl unavailable', []);
  features[174] = makeFeature(config && config.includes('CONFIG') ? 'ok' : 'info', { head: (config ?? '').slice(0, 300) }, config && config.includes('CONFIG') ? 'Kernel Config Diff source present' : 'config.gz unavailable', []);
  features[175] = guidanceFeature('info', { path: '/sys/module/*/parameters' }, 'Module Parameter Editor (guidance)', []);
  features[176] = makeFeature(lsmod ? 'ok' : 'info', { sample: (lsmod ?? '').slice(0, 600) }, lsmod ? 'lsmod Dependency Viewer sample' : 'lsmod unavailable', []);
  features[177] = guidanceFeature('info', { cmd: 'modinfo' }, 'modinfo Browser (guidance)', []);
  features[178] = guidanceFeature('info', { path: '/etc/modprobe.d' }, 'modprobe Configuration Editor (guidance)', []);
  features[179] = guidanceFeature('info', { cmd: 'lsinitrd' }, 'initramfs Content Inspector (guidance)', []);
  features[180] = guidanceFeature('info', { cmd: 'systemd-analyze plot' }, 'Bootchart Generator (guidance)', []);
  return { available: Boolean(dmesg || cmdline || lsmod), features };
  } catch {
    return emptyCollector();
  }
}
