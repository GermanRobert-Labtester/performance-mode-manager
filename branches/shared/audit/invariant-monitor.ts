// Behaviour invariant monitor — polls typed safety invariants during development mode.

import actionLog from './action-log-service.js';
import type { ActionLogService } from './action-log-service.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';

export interface InvariantResult { readonly ok: boolean; readonly detail: string }
export interface AuditInvariant {
  readonly id: string;
  readonly description: string;
  readonly severity: string;
  readonly check: (context: { readonly log: ActionLogService }) => Promise<InvariantResult>;
}
export interface InvariantRow extends InvariantResult {
  readonly id: string;
  readonly severity: string;
  readonly description: string;
  readonly at: number;
}

export const DEFAULT_INVARIANTS: readonly AuditInvariant[] = Object.freeze([
  {
    id: 'no_silent_privilege',
    description: 'Privileged actions must be user-confirmed or explicitly logged as auto',
    severity: 'CRITICAL',
    check: async ({ log }: { readonly log: ActionLogService }) => {
      const rows = await log.list({ limit: 20 });
      const silent = rows.filter(r =>
        r.userConfirmed === false && r.autoApplied === true && r.metadata.acknowledged !== true
      );
      return {
        ok: silent.length === 0,
        detail: silent.length ? `${silent.length} silent privileged actions` : 'ok',
      };
    },
  },
  {
    id: 'verification_or_pending',
    description: 'Successful mutations must have a verification badge',
    severity: 'CRITICAL',
    check: async ({ log }: { readonly log: ActionLogService }) => {
      const rows = await log.list({ limit: 30 });
      const bad = rows.filter(r =>
        r.outcome === 'success'
        && !r.verificationBadge
      );
      return {
        ok: bad.length === 0,
        detail: bad.length ? `${bad.length} success rows without badge` : 'ok',
      };
    },
  },
  {
    id: 'rollback_preserves_log',
    description: 'Rollback leaves a durable log trail',
    severity: 'HIGH',
    check: async ({ log }: { readonly log: ActionLogService }) => {
      const rows = await log.list({ limit: 50 });
      const rollbacks = rows.filter(r => r.rollbackApplied);
      const missing = rollbacks.filter(r => !r.preSnapshot);
      return {
        ok: missing.length === 0,
        detail: missing.length ? 'rollback without preSnapshot' : 'ok',
      };
    },
  },
  {
    id: 'emergency_recover_fast',
    description: 'Emergency recovery module must import in <200ms',
    severity: 'CRITICAL',
    check: async () => {
      const start = Date.now();
      await import('../recovery/emergency-recover.js');
      const ms = Date.now() - start;
      return { ok: ms < 200, detail: `import ${ms}ms` };
    },
  },
]);

export class InvariantMonitor {
  readonly invariants: readonly AuditInvariant[];
  readonly intervalMs: number;
  readonly log: ActionLogService;
  readonly onViolation: (row: InvariantRow) => void;
  private timer: NodeJS.Timeout | null;
  readonly violations: InvariantRow[];
  paused: boolean;
  lastRun: { readonly at: number; readonly results: InvariantRow[] } | null;
  /** M-07: prevent overlapping async runs on the interval timer. */
  private runInFlight: boolean;

  constructor({
    invariants = DEFAULT_INVARIANTS,
    intervalMs = 5000,
    log = actionLog,
    onViolation,
  }: {
    readonly invariants?: readonly AuditInvariant[];
    readonly intervalMs?: number;
    readonly log?: ActionLogService;
    readonly onViolation?: (row: InvariantRow) => void;
  } = {}) {
    this.invariants = invariants;
    this.intervalMs = intervalMs;
    this.log = log;
    this.onViolation = onViolation ?? (() => {});
    this.timer = null;
    this.violations = [];
    this.paused = false;
    this.lastRun = null;
    this.runInFlight = false;
  }

  async runOnce(): Promise<{ readonly paused: true } | { readonly at: number; readonly results: InvariantRow[] } | { readonly skipped: true }> {
    if (this.paused) return { paused: true };
    if (this.runInFlight) return { skipped: true };
    this.runInFlight = true;
    try {
      const results: InvariantRow[] = [];
      for (const inv of this.invariants) {
        // Stop mid-run once a CRITICAL violation freezes the monitor.
        if (this.paused) break;
        let result;
        try {
          result = await inv.check({ log: this.log });
        } catch (error: unknown) {
          result = { ok: false, detail: error instanceof Error ? error.message : String(error) };
        }
        const row: InvariantRow = {
          id: inv.id,
          severity: inv.severity,
          description: inv.description,
          ...result,
          at: Date.now(),
        };
        results.push(row);
        if (!result.ok) {
          this.violations.push(row);
          this.onViolation(row);
          if (inv.severity === 'CRITICAL') this.paused = true;
        }
      }
      this.lastRun = { at: Date.now(), results };
      return this.lastRun;
    } finally {
      this.runInFlight = false;
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.runOnce().catch((error: unknown) => {
        logWarn('Invariant monitor run failed:', sanitizeErrorMessage(error));
      });
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  acknowledge(): void {
    this.paused = false;
  }
}

export default InvariantMonitor;
