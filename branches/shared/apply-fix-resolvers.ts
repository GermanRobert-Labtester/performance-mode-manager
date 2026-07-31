// Fix-type dispatch for resolveFix — kept separate to cap apply-fix complexity.
import type { PrivilegedCommandRunner } from './tuning/privileged-file-write.js';
import { HANDLERS } from './apply-fix-handlers.js';
import { type FixResult, normalizeFixResult } from './apply-fix-helpers.js';

export type { FixResult } from './apply-fix-helpers.js';
export { normalizeFixResult } from './apply-fix-helpers.js';

export async function dispatchFix(
  type: string,
  params: Readonly<Record<string, unknown>>,
  authSession: PrivilegedCommandRunner | null,
): Promise<FixResult> {
  const handler = HANDLERS[type];
  if (!handler) return { success: false, error: `Unknown fix type: ${type}` };
  return handler(params, authSession);
}
