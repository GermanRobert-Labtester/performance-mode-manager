// Settings transaction engine — atomic multi-change operations.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';
import { capturePreChangeSnapshot, restorePreChangeSnapshot } from './pre-change-snapshot.js';
import { previewTransaction } from './command-preview.js';
import { classifyFixRisk, riskSummary } from './risk-classification.js';
import auditJournal from './audit-journal.js';
import { applyFixDescriptor } from '../apply-fix.js';

const TABLE = 'safety_transactions';
const MAX_OPEN = 20;

function txnId() {
  return `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

export class SettingsTransactionEngine {
  constructor({
    db = CODEX_DB,
    applyFn = applyFixDescriptor,
    journal = auditJournal,
  } = {}) {
    this.db = db;
    this.applyFn = applyFn;
    this.journal = journal;
  }

  async init() {
    await this.db.init();
  }

  async begin({ fixes = [], label = 'transaction', userConfirmed = false } = {}) {
    await this.init();
    if (!Array.isArray(fixes) || fixes.length === 0) {
      return { success: false, error: 'No fixes in transaction' };
    }
    const snapshot = await capturePreChangeSnapshot({ label: `pre-${label}` });
    const preview = previewTransaction(fixes);
    const risks = fixes.map(f => ({
      type: f.type,
      risk: classifyFixRisk(f),
      summary: riskSummary(classifyFixRisk(f)),
    }));
    const txn = {
      id: txnId(),
      label,
      status: 'open',
      startedAt: Date.now(),
      fixes,
      snapshot,
      preview,
      risks,
      userConfirmed,
      results: [],
    };
    const rows = await this.db.readTable(TABLE);
    rows.push(txn);
    await this.db.writeTable(TABLE, rows.slice(-MAX_OPEN * 4));
    await this.journal.append({
      kind: 'transaction.begin',
      transactionId: txn.id,
      label,
      fixCount: fixes.length,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(preview)).digest('hex'),
    });
    return { success: true, transaction: txn };
  }

  async commit(transactionId, { userConfirmed = true } = {}) {
    await this.init();
    const rows = await this.db.readTable(TABLE);
    const txn = rows.find(r => r.id === transactionId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    if (txn.status !== 'open') return { success: false, error: `Transaction ${txn.status}` };

    txn.status = 'applying';
    txn.userConfirmed = userConfirmed;
    await this.db.writeTable(TABLE, rows);

    const results = [];
    let failed = false;
    for (const fix of txn.fixes) {
      const result = await this.applyFn(fix, {
        usePipeline: true,
        userConfirmed,
        snapshotLabel: txn.label,
      });
      results.push({ fix, result });
      if (!result?.success) {
        failed = true;
        break;
      }
    }

    if (failed) {
      const rollback = await restorePreChangeSnapshot(txn.snapshot);
      txn.status = 'rolled_back';
      txn.rollback = rollback;
      txn.results = results;
      txn.endedAt = Date.now();
      await this.db.writeTable(TABLE, rows);
      await this.journal.append({
        kind: 'transaction.rollback',
        transactionId: txn.id,
        reason: 'apply_failure',
        resultHash: crypto.createHash('sha256').update(JSON.stringify(rollback)).digest('hex'),
      });
      return { success: false, transaction: txn, rollback };
    }

    txn.status = 'committed';
    txn.results = results;
    txn.endedAt = Date.now();
    await this.db.writeTable(TABLE, rows);
    await this.journal.append({
      kind: 'transaction.commit',
      transactionId: txn.id,
      fixCount: txn.fixes.length,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(results)).digest('hex'),
    });
    return { success: true, transaction: txn };
  }

  async abort(transactionId) {
    await this.init();
    const rows = await this.db.readTable(TABLE);
    const txn = rows.find(r => r.id === transactionId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    txn.status = 'aborted';
    txn.endedAt = Date.now();
    await this.db.writeTable(TABLE, rows);
    await this.journal.append({ kind: 'transaction.abort', transactionId });
    return { success: true, transaction: txn };
  }

  async list({ limit = 20 } = {}) {
    await this.init();
    const rows = await this.db.readTable(TABLE);
    return rows.slice(-limit).reverse();
  }

  async getOpen() {
    const rows = await this.list({ limit: MAX_OPEN });
    return rows.filter(r => r.status === 'open' || r.status === 'applying');
  }

  async get(id) {
    const rows = await this.list({ limit: MAX_OPEN * 4 });
    return rows.find(r => r.id === id) ?? null;
  }
}

export default new SettingsTransactionEngine();