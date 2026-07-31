// Transactional apply + rollback — atomic optimisation attempts with recovery.

import { applyFixDescriptor } from '../apply-fix.js';
import type { OptimizationFix } from './contracts.js';

export interface OptimizationApplyResult {
  readonly success: boolean;
  readonly verification?: unknown;
  readonly rollback?: unknown;
  readonly logId?: string | null;
  readonly error?: string | null;
}

export interface ApplyOptions {
  readonly usePipeline?: boolean;
  readonly userConfirmed?: boolean;
  readonly snapshotLabel?: string;
}

export type OptimizationApplyFn = (
  fix: OptimizationFix,
  options?: ApplyOptions,
) => OptimizationApplyResult | Promise<OptimizationApplyResult>;

export interface OptimizationTransaction {
  readonly id: string;
  readonly fix: OptimizationFix;
  readonly label: string;
  readonly startedAt: number;
  status: 'open' | 'committed' | 'failed' | 'aborted';
  result?: OptimizationApplyResult;
  endedAt?: number;
}

export class TransactionalApplyService {
  readonly pipeline: unknown;
  readonly applyFn: OptimizationApplyFn;
  readonly openTransactions: Map<string, OptimizationTransaction>;

  constructor({
    pipeline = null,
    applyFn = applyFixDescriptor,
  }: {
    readonly pipeline?: unknown;
    readonly applyFn?: OptimizationApplyFn;
  } = {}) {
    this.pipeline = pipeline;
    this.applyFn = applyFn;
    this.openTransactions = new Map();
  }

  begin(fix: OptimizationFix, { label = 'transaction' }: { readonly label?: string } = {}): OptimizationTransaction {
    const id = `txn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const txn: OptimizationTransaction = { id, fix, label, startedAt: Date.now(), status: 'open' };
    this.openTransactions.set(id, txn);
    return txn;
  }

  async commit(txnId: string, { userConfirmed = true }: { readonly userConfirmed?: boolean } = {}) {
    const txn = this.openTransactions.get(txnId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    const result = await this.applyFn(txn.fix, {
      usePipeline: true,
      userConfirmed,
      snapshotLabel: txn.label,
    });
    txn.status = result.success ? 'committed' : 'failed';
    txn.result = result;
    txn.endedAt = Date.now();
    this.openTransactions.delete(txnId);
    return {
      success: result.success,
      transaction: txn,
      verification: result.verification ?? null,
      rollback: result.rollback ?? null,
      logId: result.logId ?? null,
      error: result.error ?? null,
    };
  }

  async abort(txnId: string) {
    const txn = this.openTransactions.get(txnId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    txn.status = 'aborted';
    txn.endedAt = Date.now();
    this.openTransactions.delete(txnId);
    return { success: true, transaction: txn };
  }
}

export default new TransactionalApplyService();
