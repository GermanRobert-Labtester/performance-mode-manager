// Startup recovery — detect interrupted transactions and restore safely.

import { restorePreChangeSnapshot } from './pre-change-snapshot.js';
import auditJournal from './audit-journal.js';
import crypto from 'crypto';

export async function recoverInterruptedTransactions(engine, { journal = auditJournal } = {}) {
  const open = await engine.getOpen();
  const interrupted = open.filter(t => t.status === 'applying');
  const pending = open.filter(t => t.status === 'open');

  const recoveries = [];
  for (const txn of [...interrupted, ...pending]) {
    let rollback = null;
    if (txn.snapshot) {
      rollback = await restorePreChangeSnapshot(txn.snapshot);
    }
    const rows = await engine.db.readTable('safety_transactions');
    const row = rows.find(r => r.id === txn.id);
    if (row) {
      row.status = 'recovered';
      row.recoveredAt = Date.now();
      row.rollback = rollback;
      await engine.db.writeTable('safety_transactions', rows);
    }
    await journal.append({
      kind: 'startup.recovery',
      transactionId: txn.id,
      previousStatus: txn.status,
      success: rollback?.success !== false,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(rollback ?? {})).digest('hex'),
    });
    recoveries.push({ transactionId: txn.id, rollback });
  }

  return {
    recovered: recoveries.length,
    recoveries,
    hadInterrupted: interrupted.length > 0,
  };
}

export default { recoverInterruptedTransactions };