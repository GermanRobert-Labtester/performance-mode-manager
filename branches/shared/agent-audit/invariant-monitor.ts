// Typed behaviour invariant monitor for development mode.

export interface AgentInvariantContext {
  readonly lastPrivilegedWrite?: { readonly userConfirmed?: boolean } | null;
  readonly actionInProgress?: boolean;
  readonly undoStackDepth?: number;
  readonly lastSuccess?: unknown;
  readonly lastVerification?: unknown;
  readonly [key: string]: unknown;
}
export interface AgentInvariant {
  readonly id: string;
  readonly check: (context: AgentInvariantContext) => boolean;
  readonly message: string;
}
export interface AgentInvariantViolation { readonly id: string; readonly message: string; readonly at: number }

export const INVARIANTS: readonly AgentInvariant[] = Object.freeze([
  {
    id: 'privileged_write_confirmed',
    check: (ctx: AgentInvariantContext) => !ctx.lastPrivilegedWrite || ctx.lastPrivilegedWrite.userConfirmed === true,
    message: 'No privileged write without user confirmation',
  },
  {
    id: 'rollback_stack_nonempty',
    check: (ctx: AgentInvariantContext) => !ctx.actionInProgress || (ctx.undoStackDepth ?? 0) > 0,
    message: 'Rollback stack must not be empty during in-progress action',
  },
  {
    id: 'verification_after_success',
    check: (ctx: AgentInvariantContext) => !ctx.lastSuccess || ctx.lastVerification != null,
    message: 'Verification must run after successful action',
  },
]);

export class InvariantMonitor {
  readonly intervalMs: number;
  readonly onViolation: (hits: readonly AgentInvariantViolation[]) => void;
  ctx: AgentInvariantContext;
  private timer: NodeJS.Timeout | null;
  readonly violations: AgentInvariantViolation[];

  constructor({ intervalMs = 5000, onViolation }: {
    readonly intervalMs?: number;
    readonly onViolation?: (hits: readonly AgentInvariantViolation[]) => void;
  } = {}) {
    this.intervalMs = intervalMs;
    this.onViolation = onViolation ?? (() => {});
    this.ctx = {};
    this.timer = null;
    this.violations = [];
  }

  updateContext(patch: AgentInvariantContext): void {
    this.ctx = { ...this.ctx, ...patch };
  }

  checkOnce() {
    const hits: AgentInvariantViolation[] = [];
    for (const inv of INVARIANTS) {
      if (!inv.check(this.ctx)) hits.push({ id: inv.id, message: inv.message, at: Date.now() });
    }
    if (hits.length) {
      this.violations.push(...hits);
      this.onViolation(hits);
    }
    return { ok: hits.length === 0, violations: hits };
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.checkOnce(), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

export default InvariantMonitor;
