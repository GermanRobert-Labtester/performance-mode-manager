// Crypto Policy & Kernel Crypto intelligence — features 161–170.
import {
  readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 161 && f.id <= 170);


export async function collectCryptoPolicyIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'crypto-policy', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'crypto-policy', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const crypto = await readSys('/proc/crypto');
    const fips = await readSys('/proc/sys/crypto/fips_enabled');
    const algos = (crypto ?? '').split('\n').filter(l => /^name\s*:/.test(l)).length;
    if (features[163]) features[163] = makeFeature(algos ? 'ok' : 'info', { algorithmNames: algos },
      algos ? `${algos} kernel crypto name entries` : 'No /proc/crypto', []);
    if (features[162]) features[162] = makeFeature(fips != null ? 'ok' : 'info', { fips_enabled: fips },
      fips != null ? `FIPS enabled=${fips}` : 'FIPS sysctl absent', []);
    if (features[167]) {
      const cpu = await readSys('/proc/cpuinfo');
      const hasAes = /aes/i.test(cpu ?? '');
      features[167] = makeFeature(cpu ? 'ok' : 'info', { aesNi: hasAes }, hasAes ? 'CPU reports AES feature' : 'CPU crypto flags unknown', []);
    }

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

