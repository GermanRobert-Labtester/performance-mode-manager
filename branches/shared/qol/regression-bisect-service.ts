// Typed Git-bisect-style planner over reversible optimisation actions.
export interface ReversibleAction { readonly timestamp: number; readonly undo: unknown; readonly [key: string]: unknown }
export interface BisectPlan {
  readonly ok: true;
  readonly candidates: readonly ReversibleAction[];
  readonly midpoint: number;
  readonly next: ReversibleAction | undefined;
  readonly remaining: number;
  readonly instruction: string;
}

export interface BisectFailure {
  readonly ok: false;
  readonly error: string;
}

export interface CompletedBisectPlan {
  readonly ok: true;
  readonly complete: true;
  readonly culprit: ReversibleAction;
}

export interface PendingBisectPlan extends BisectPlan {
  readonly complete: false;
}

export type BisectBuildResult = BisectPlan | BisectFailure;
export type BisectAdvanceResult = CompletedBisectPlan | PendingBisectPlan | BisectFailure;

export function buildRegressionBisect(
  actions: readonly ReversibleAction[] | null | undefined,
  { goodAt, badAt }: { readonly goodAt: number; readonly badAt: number },
): BisectBuildResult {
  const candidates = (actions ?? []).filter(action => action?.timestamp > goodAt && action.timestamp <= badAt && action.undo).sort((a, b) => a.timestamp - b.timestamp);
  if (!Number.isFinite(goodAt) || !Number.isFinite(badAt) || goodAt >= badAt) return { ok: false, error: 'Choose a good time before a bad time' };
  if (!candidates.length) return { ok: false, error: 'No reversible actions in this interval' };
  const midpoint = Math.floor((candidates.length - 1) / 2);
  return { ok: true, candidates, midpoint, next: candidates[midpoint], remaining: candidates.length, instruction: 'Revert or replay through the proposed midpoint, run the benchmark, then mark the result good or bad.' };
}

export function advanceRegressionBisect(
  plan: BisectPlan | null | undefined,
  verdict: unknown,
): BisectAdvanceResult {
  if (!plan?.ok || (verdict !== 'good' && verdict !== 'bad')) return { ok: false, error: 'Invalid bisect verdict' };
  const items = plan.candidates;
  const start = verdict === 'good' ? plan.midpoint + 1 : 0;
  const end = verdict === 'bad' ? plan.midpoint : items.length - 1;
  const subset = items.slice(start, end + 1);
  const culprit = subset[0] ?? items[plan.midpoint];
  if (subset.length <= 1 && culprit) return { ok: true, complete: true, culprit };
  const midpoint = Math.floor((subset.length - 1) / 2);
  return {
    ok: true,
    complete: false,
    candidates: subset,
    midpoint,
    next: subset[midpoint],
    remaining: subset.length,
    instruction: 'Revert or replay through the proposed midpoint, run the benchmark, then mark the result good or bad.',
  };
}
