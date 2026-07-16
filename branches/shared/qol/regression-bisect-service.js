// Git-bisect-style planner over reversible optimisation actions.
export function buildRegressionBisect(actions, { goodAt, badAt }) {
  const candidates = (actions ?? []).filter(action => action?.timestamp > goodAt && action.timestamp <= badAt && action.undo).sort((a, b) => a.timestamp - b.timestamp);
  if (!Number.isFinite(goodAt) || !Number.isFinite(badAt) || goodAt >= badAt) return { ok: false, error: 'Choose a good time before a bad time' };
  if (!candidates.length) return { ok: false, error: 'No reversible actions in this interval' };
  const midpoint = Math.floor((candidates.length - 1) / 2);
  return { ok: true, candidates, midpoint, next: candidates[midpoint], remaining: candidates.length, instruction: 'Revert or replay through the proposed midpoint, run the benchmark, then mark the result good or bad.' };
}

export function advanceRegressionBisect(plan, verdict) {
  if (!plan?.ok || !['good', 'bad'].includes(verdict)) return { ok: false, error: 'Invalid bisect verdict' };
  const items = plan.candidates;
  const start = verdict === 'good' ? plan.midpoint + 1 : 0;
  const end = verdict === 'bad' ? plan.midpoint : items.length - 1;
  const subset = items.slice(start, end + 1);
  if (subset.length <= 1) return { ok: true, complete: true, culprit: subset[0] ?? items[plan.midpoint] };
  const midpoint = Math.floor((subset.length - 1) / 2);
  return { ok: true, complete: false, candidates: subset, midpoint, next: subset[midpoint], remaining: subset.length };
}
