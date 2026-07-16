// Behaviour invariant monitor — polls safety invariants during development mode.

import actionLog from './action-log-service.js';

export const DEFAULT_INVARIANTS = Object.freeze([
  {
    id: 'no_silent_privilege',
    description: 'Privileged actions must be user-confirmed or explicitly logged as auto',
    severity: 'CRITICAL',
    check: async ({ log }) => {
      const rows = await log.list({ limit: 20 });
      const silent = rows.filter(r =>
        r.userConfirmed === false && r.autoApplied === true && !r.metadata?.acknowledged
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
    check: async ({ log }) => {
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
    check: async ({ log }) => {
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
  constructor({
    invariants = DEFAULT_INVARIANTS,
    intervalMs = 5000,
    log = actionLog,
    onViolation,
  } = {}) {
    this.invariants = invariants;
    this.intervalMs = intervalMs;
    this.log = log;
    this.onViolation = onViolation ?? (() => {});
    this._timer = null;
    this.violations = [];
    this.paused = false;
    this.lastRun = null;
  }

  async runOnce() {
    if (this.paused) return { paused: true };
    const results = [];
    for (const inv of this.invariants) {
      let result;
      try {
        result = await inv.check({ log: this.log });
      } catch (error) {
        result = { ok: false, detail: error?.message ?? String(error) };
      }
      const row = {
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
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.runOnce().catch(() => {});
    }, this.intervalMs);
    if (typeof this._timer.unref === 'function') this._timer.unref();
  }

  stop() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  acknowledge() {
    this.paused = false;
  }
}

export default InvariantMonitor;
