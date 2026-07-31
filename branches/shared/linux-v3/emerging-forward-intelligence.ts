// Emerging / forward-looking kernel & platform intelligence — features 175–194.
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseThpPolicy,
  parseVulnerabilityLines,
  rankEtcHits,
  semanticMatchScore,
} from './emerging-forward-pure.js';
export * from './emerging-forward-pure.js';
import {
  inspectLandlock,
  inspectIoUring,
  inspectBpfLsm,
  inspectCpuVulnerabilities,
  inspectIma,
  inspectKdump,
  inspectPerfParanoid,
  inspectLockdown,
  inspectMdadm,
  inspectOomd,
  inspectKsm,
  inspectThp,
  inspectNspawn,
  semanticEtcSearch,
  inspectFutexFeatures,
  inspectMglru,
  inspectOomGroup,
  inspectPsiStack,
  inspectZstdModule,
  evaluateEmergingManifest,
} from './emerging-forward-collectors.js';
export {
  inspectLandlock,
  inspectIoUring,
  inspectBpfLsm,
  inspectCpuVulnerabilities,
  inspectIma,
  inspectKdump,
  inspectPerfParanoid,
  inspectLockdown,
  inspectMdadm,
  inspectOomd,
  inspectKsm,
  inspectThp,
  inspectNspawn,
  semanticEtcSearch,
  inspectFutexFeatures,
  inspectMglru,
  inspectOomGroup,
  inspectPsiStack,
  inspectZstdModule,
  evaluateEmergingManifest,
} from './emerging-forward-collectors.js';

export async function collectEmergingForwardIntelligence(
  options: { readonly etcQuery?: string } = {},
): Promise<CollectorResult & { readonly moduleKey: 'emerging-forward' }> {
  const query = options.etcQuery ?? 'swappiness';
  const parts = await Promise.all([
    inspectLandlock(),
    inspectIoUring(),
    inspectBpfLsm(),
    inspectCpuVulnerabilities(),
    inspectIma(),
    inspectKdump(),
    inspectPerfParanoid(),
    inspectLockdown(),
    inspectMdadm(),
    inspectOomd(),
    inspectKsm(),
    inspectThp(),
    inspectNspawn(),
    semanticEtcSearch(query),
    inspectFutexFeatures(),
    inspectMglru(),
    inspectOomGroup(),
    inspectPsiStack(),
    inspectZstdModule(),
    evaluateEmergingManifest(),
  ]);

  const features: FeatureMap = {};
  let available = false;
  for (const part of parts) {
    if (part?.available) available = true;
    Object.assign(features, part.features ?? {});
  }

  return { available, features, moduleKey: 'emerging-forward' };
}
