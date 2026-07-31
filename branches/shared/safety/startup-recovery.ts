// Startup recovery — detect interrupted transactions and restore safely.

import { restorePreChangeSnapshot, type PreChangeSnapshot } from './pre-change-snapshot.js';
import auditJournal from './audit-journal.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord } from '../safe-json.js';
import { isExplicitSuccess } from '../outcome.js';
import crypto from 'crypto';

interface Transaction {
  id: string;
  status: string;
  snapshot?: PreChangeSnapshot | null;
}

interface RecoveryResult {
  transactionId: string;
  rollback: unknown;
  success: boolean;
  status: 'recovered' | 'unrecoverable';
}

interface Engine {
  getOpen: () => Promise<readonly Transaction[]>;
  db: Pick<JsonDb, 'readTable' | 'writeTable'>;
}

export async function recoverInterruptedTransactions(
  engine: Engine,
  { journal = auditJournal }: { journal?: typeof auditJournal } = {},
): Promise<{
  recovered: number;
  unrecoverable: number;
  recoveries: RecoveryResult[];
  hadInterrupted: boolean;
}> {
  const open = await engine.getOpen();
  const interrupted = open.filter((t) => t.status === 'applying');
  const pending = open.filter((t) => t.status === 'open');

  const recoveries: RecoveryResult[] = [];
  for (const txn of [...interrupted, ...pending]) {
    const rollback = txn.snapshot
      ? await restorePreChangeSnapshot(txn.snapshot)
      : null;
    // Fail closed: no snapshot or failed restore is not "recovered".
    const success = isExplicitSuccess(rollback);
    const status = success ? 'recovered' as const : 'unrecoverable' as const;

    const rows = await engine.db.readTable('safety_transactions');
    const row = rows.find((r) => r.id === txn.id);
    if (row) {
      row.status = status;
      row.recoveredAt = Date.now();
      row.rollback = rollback === null ? null : cloneJsonRecord(rollback);
      await engine.db.writeTable('safety_transactions', rows);
    }
    await journal.append({
      kind: 'startup.recovery',
      transactionId: txn.id,
      previousStatus: txn.status,
      success,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(rollback ?? {})).digest('hex'),
    });
    recoveries.push({ transactionId: txn.id, rollback, success, status });
  }

  return {
    recovered: recoveries.filter((r) => r.success).length,
    unrecoverable: recoveries.filter((r) => !r.success).length,
    recoveries,
    hadInterrupted: interrupted.length > 0,
  };
}

export default { recoverInterruptedTransactions };
