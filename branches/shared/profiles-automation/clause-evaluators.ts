// Per-signal clause evaluators for automation conditions.
import type { AutomationContext } from './condition-types.js';
import { isJsonObject } from '../safe-json.js';
import { HANDLERS_A } from './clause-handlers-a.js';
import { HANDLERS_B } from './clause-handlers-b.js';
import type { ClauseEvaluation } from './clause-eval-types.js';

export type { ClauseEvaluation } from './clause-eval-types.js';

const HANDLERS: Readonly<Record<string, (
  clause: Record<string, unknown>,
  context: AutomationContext,
) => ClauseEvaluation>> = {
  ...HANDLERS_A,
  ...HANDLERS_B,
};

export function evaluateClause(clause: unknown, context: AutomationContext = {}): ClauseEvaluation {
  if (!isJsonObject(clause) || typeof clause.signal !== 'string') {
    return { matched: false, reason: 'invalid clause' };
  }
  const handler = HANDLERS[clause.signal];
  if (!handler) return { matched: false, reason: `unknown signal ${clause.signal}` };
  return handler(clause, context);
}
