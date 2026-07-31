import type { AuthenticatedOperation, SensitiveAuth } from './contracts.js';

/** Force a fresh password, then run a privileged operation. */
export async function withFreshAuth(
  sensitiveAuth: SensitiveAuth,
  run: AuthenticatedOperation,
): Promise<unknown> {
  const auth = await sensitiveAuth.authenticateFresh();
  if (!auth?.ok) return { success: false, needsAuth: true, error: 'Authentication required' };
  return run(sensitiveAuth);
}
