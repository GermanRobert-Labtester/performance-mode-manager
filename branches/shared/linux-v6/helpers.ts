// Shared helpers for linux-v6 intelligence collectors.
// fillFeatureRange / featureOrGuidance live in linux-deep (single contract).
export * from '../linux-deep/helpers.js';
export { parseKernelVersion, kernelAtLeast, scoreFromStatuses } from '../linux-v3/helpers.js';
export { guidanceFeature, toolAvailable } from '../linux-v4/helpers.js';
