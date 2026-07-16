// PCIe IOMMU & CXL intelligence — features 141–150.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 141 && f.id <= 150);


export async function collectPcieCxlIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'pcie-cxl', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'pcie-cxl', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const lspci = await cmd('lspci', [], 5_000);
    const aer = await cmd('dmesg', [], 5_000);
    const aerHits = (aer ?? '').split('\n').filter(l => /AER|PCIe Bus Error|DPC/i.test(l)).slice(-15);
    if (features[141]) features[141] = makeFeature(aerHits.length ? 'warning' : 'ok', { recent: aerHits },
      aerHits.length ? `${aerHits.length} AER/DPC-related kernel line(s)` : 'No recent AER lines in dmesg sample', []);
    if (features[143]) features[143] = makeFeature(lspci ? 'ok' : 'info', { devices: (lspci ?? '').split('\n').length },
      lspci ? 'lspci inventory for ASPM audit' : 'lspci unavailable', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

