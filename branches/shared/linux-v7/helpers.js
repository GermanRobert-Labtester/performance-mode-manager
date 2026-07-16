// Shared helpers for linux-v7 intelligence collectors.
export * from '../linux-deep/helpers.js';
export { parseKernelVersion, kernelAtLeast, scoreFromStatuses } from '../linux-v3/helpers.js';
export { guidanceFeature, toolAvailable } from '../linux-v4/helpers.js';

import { makeFeature } from '../linux-deep/helpers.js';

export function fillFeatureRange(start, end, builder) {
  const features = {};
  for (let id = start; id <= end; id += 1) {
    const built = builder(id);
    if (built) features[id] = built;
  }
  return features;
}

export function featureOrGuidance(live, status, data, narrative, recommendations = []) {
  if (live) return makeFeature(status, data, narrative, recommendations);
  return makeFeature(
    status === 'unavailable' ? 'info' : status,
    { ...data, guidanceOnly: true },
    narrative,
    recommendations,
  );
}
