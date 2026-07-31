// Shared long-operation progress state machine (renderer + TUI consume the shape).

/**
 * @typedef {'on-track' | 'slow' | 'error' | 'indeterminate'} ProgressPace
 */

/**
 * @param {{ elapsedMs: number, fraction?: number | null }} input
 * @returns {number | null} ETA in ms, or null when unknown
 */
export type ProgressPace = 'on-track' | 'slow' | 'error' | 'indeterminate';

export interface ProgressState {
  step?: number;
  totalSteps?: number;
  description?: string;
  fraction?: number | null;
  startedAt?: number;
  now?: number;
}

export interface ProgressView {
  description: string;
  stepLabel: string | null;
  fraction: number | null;
  elapsedMs: number;
  etaMs: number | null;
  pace: ProgressPace;
  token: '--success' | '--warning' | '--danger' | '--text-secondary';
  indeterminate: boolean;
}

export function estimateEtaMs({
  elapsedMs,
  fraction,
}: {
  elapsedMs: number;
  fraction?: number | null;
}): number | null {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const f = Number.isFinite(fraction) ? fraction : null;
  if (f == null || f <= 0 || f >= 1) return null;
  const total = elapsed / f;
  const remaining = total - elapsed;
  return Number.isFinite(remaining) && remaining >= 0 ? Math.round(remaining) : null;
}

/**
 * @param {{ fraction?: number | null, expectedFraction?: number | null, elapsedMs: number }} input
 * @returns {ProgressPace}
 */
export function progressPace({
  fraction,
  expectedFraction,
  elapsedMs,
}: {
  fraction?: number | null;
  expectedFraction?: number | null;
  elapsedMs: number;
}): ProgressPace {
  if (fraction == null || !Number.isFinite(fraction)) return 'indeterminate';
  if (fraction < 0) return 'error';
  const expected = Number.isFinite(expectedFraction) ? expectedFraction : null;
  if (expected != null && fraction + 0.05 < expected) return 'slow';
  if (elapsedMs > 120_000 && fraction < 0.1) return 'slow';
  return 'on-track';
}

/**
 * @param {ProgressPace} pace
 * @returns {'--success' | '--warning' | '--danger' | '--text-secondary'}
 */
export function progressToken(pace: ProgressPace): ProgressView['token'] {
  if (pace === 'error') return '--danger';
  if (pace === 'slow') return '--warning';
  if (pace === 'on-track') return '--success';
  return '--text-secondary';
}

/**
 * @param {{
 *   step?: number,
 *   totalSteps?: number,
 *   description?: string,
 *   fraction?: number | null,
 *   startedAt?: number,
 *   now?: number,
 * }} state
 */
export function buildProgressView(state: ProgressState = {}): ProgressView {
  const step = typeof state.step === 'number' && Number.isFinite(state.step) ? state.step : null;
  const totalSteps =
    typeof state.totalSteps === 'number' && Number.isFinite(state.totalSteps)
      ? state.totalSteps
      : null;
  const fraction = typeof state.fraction === 'number' && Number.isFinite(state.fraction)
    ? Math.min(1, Math.max(0, state.fraction))
    : (step != null && totalSteps != null && totalSteps > 0 ? step / totalSteps : null);
  const startedAt =
    typeof state.startedAt === 'number' && Number.isFinite(state.startedAt)
      ? state.startedAt
      : Date.now();
  const now =
    typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : Date.now();
  const elapsedMs = Math.max(0, now - startedAt);
  const expectedFraction = totalSteps != null && step != null && totalSteps > 0
    ? Math.min(1, step / totalSteps)
    : null;
  const pace = progressPace({ fraction, expectedFraction, elapsedMs });
  const etaMs = estimateEtaMs({ elapsedMs, fraction });
  const stepLabel = step != null && totalSteps != null ? `Step ${step} of ${totalSteps}` : null;
  return {
    description: state.description ?? '',
    stepLabel,
    fraction,
    elapsedMs,
    etaMs,
    pace,
    token: progressToken(pace),
    indeterminate: fraction == null,
  };
}

export function formatProgressBar(fraction: number | null | undefined, width = 20): string {
  const f =
    typeof fraction === 'number' && Number.isFinite(fraction)
      ? Math.min(1, Math.max(0, fraction))
      : null;
  if (f == null) return `${'·'.repeat(width)}`;
  const filled = Math.round(f * width);
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`;
}
