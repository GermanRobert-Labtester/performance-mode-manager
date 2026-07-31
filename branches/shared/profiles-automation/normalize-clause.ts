// Per-signal clause normalisation for persisted automation rules.
import { SIGNALS } from './condition-types.js';
import type { AutomationClause } from './condition-types.js';
import { isJsonObject } from '../safe-json.js';
import { member } from './normalize-clause-utils.js';
import { NORMALIZERS } from './normalize-clause-normalizers.js';

export { member, normalizeExecutable } from './normalize-clause-utils.js';

export function normalizeClause(clause: unknown): AutomationClause | null {
  if (!isJsonObject(clause) || !member(SIGNALS, clause.signal)) return null;
  const normalizer = NORMALIZERS[clause.signal];
  return normalizer ? normalizer(clause) : null;
}
