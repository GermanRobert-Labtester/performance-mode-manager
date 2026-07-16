// Shared helpers for linux-v4 intelligence collectors.
export * from '../linux-deep/helpers.js';
export { parseKernelVersion, kernelAtLeast, scoreFromStatuses, moduleExists } from '../linux-v3/helpers.js';

import { makeFeature } from '../linux-deep/helpers.js';

/** Guidance-only feature for high-complexity mutating operations. */
export function guidanceFeature(status, data, narrative, recommendations = []) {
  return makeFeature(status, { ...data, mutating: false, guidanceOnly: true }, narrative, recommendations);
}

/** Safe boolean from presence of tool output. */
export function toolAvailable(text) {
  return Boolean(text && String(text).trim().length > 0);
}
