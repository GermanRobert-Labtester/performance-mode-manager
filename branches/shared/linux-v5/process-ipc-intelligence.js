// Process Resources & IPC intelligence — features 191–200.
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 191 && f.id <= 200);


export async function collectProcessIpcIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'process-ipc', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'process-ipc', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const ipcs = await cmd('ipcs', [], 4_000);
    const unix = await readSys('/proc/net/unix');
    if (features[194]) features[194] = makeFeature(ipcs ? 'ok' : 'info', { sample: ipcs?.slice(0, 500) },
      ipcs ? 'SysV IPC inventory available' : 'ipcs unavailable', []);
    if (features[193]) features[193] = makeFeature(unix ? 'ok' : 'info', {
      sockets: (unix ?? '').split('\n').length,
    }, unix ? 'UNIX socket table sampled' : 'No /proc/net/unix', []);
    if (features[191]) {
      const selfFd = await cmd('ls', ['/proc/self/fd'], 2_000);
      features[191] = makeFeature(selfFd ? 'ok' : 'info', {
        selfFdCount: (selfFd ?? '').split('\n').filter(Boolean).length,
      }, 'FD leak detector scaffold (self sample)', []);
    }

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

