// Shared helpers for linux-v4 intelligence collectors.
export * from '../linux-deep/helpers.js';
export { parseKernelVersion, kernelAtLeast, scoreFromStatuses, moduleExists } from '../linux-v3/helpers.js';

import { makeFeature, type RuntimeFeature } from '../linux-deep/helpers.js';

/** Guidance-only feature for high-complexity mutating operations. */
export function guidanceFeature(
  status: unknown,
  data: unknown,
  narrative: unknown,
  recommendations: unknown = [],
): RuntimeFeature {
  const fields = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : {};
  return makeFeature(status, { ...fields, mutating: false, guidanceOnly: true }, narrative, recommendations);
}

/** Safe boolean from presence of tool output. */
export function toolAvailable(text: unknown): boolean {
  return Boolean(text && String(text).trim().length > 0);
}
