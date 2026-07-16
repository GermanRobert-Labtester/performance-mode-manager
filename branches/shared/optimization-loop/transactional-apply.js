// Transactional apply + rollback — atomic optimisation attempts with recovery.

import { applyFixDescriptor } from '../apply-fix.js';

export class TransactionalApplyService {
  constructor({ pipeline = null, applyFn = applyFixDescriptor } = {}) {
    this.pipeline = pipeline;
    this.applyFn = applyFn;
    this.openTransactions = new Map();
  }

  begin(fix, { label = 'transaction' } = {}) {
    const id = `txn-${Date.now()}`;
    const txn = { id, fix, label, startedAt: Date.now(), status: 'open' };
    this.openTransactions.set(id, txn);
    return txn;
  }

  async commit(txnId, { userConfirmed = true } = {}) {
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

  async abort(txnId) {
    const txn = this.openTransactions.get(txnId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    txn.status = 'aborted';
    txn.endedAt = Date.now();
    this.openTransactions.delete(txnId);
    return { success: true, transaction: txn };
  }
}

export default new TransactionalApplyService();