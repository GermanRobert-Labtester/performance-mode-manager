// Behaviour invariant monitor for development mode.

export const INVARIANTS = Object.freeze([
  {
    id: 'privileged_write_confirmed',
    check: ctx => !ctx.lastPrivilegedWrite || ctx.lastPrivilegedWrite.userConfirmed === true,
    message: 'No privileged write without user confirmation',
  },
  {
    id: 'rollback_stack_nonempty',
    check: ctx => !ctx.actionInProgress || (ctx.undoStackDepth ?? 0) > 0,
    message: 'Rollback stack must not be empty during in-progress action',
  },
  {
    id: 'verification_after_success',
    check: ctx => !ctx.lastSuccess || ctx.lastVerification != null,
    message: 'Verification must run after successful action',
  },
]);

export class InvariantMonitor {
  constructor({ intervalMs = 5000, onViolation } = {}) {
    this.intervalMs = intervalMs;
    this.onViolation = onViolation ?? (() => {});
    this.ctx = {};
    this._timer = null;
    this.violations = [];
  }

  updateContext(patch) {
    this.ctx = { ...this.ctx, ...patch };
  }

  checkOnce() {
    const hits = [];
    for (const inv of INVARIANTS) {
      if (!inv.check(this.ctx)) hits.push({ id: inv.id, message: inv.message, at: Date.now() });
    }
    if (hits.length) {
      this.violations.push(...hits);
      this.onViolation(hits);
    }
    return { ok: hits.length === 0, violations: hits };
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.checkOnce(), this.intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }
}

export default InvariantMonitor;