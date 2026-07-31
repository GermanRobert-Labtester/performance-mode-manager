// Settings transaction engine — atomic multi-change operations.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';
import {
  capturePreChangeSnapshot,
  isPreChangeSnapshot,
  restorePreChangeSnapshot,
  type PreChangeSnapshot,
} from './pre-change-snapshot.js';
import { previewTransaction } from './command-preview.js';
import { classifyFixRisk, riskSummary } from './risk-classification.js';
import auditJournal from './audit-journal.js';
import { applyFixDescriptor } from '../apply-fix.js';
import type { ApplyFixOptions, FixDescriptor, FixResult } from '../apply-fix.js';
import type { JsonDb } from '../storage/json-db.js';
import type { AuditJournal } from './audit-journal.js';
import { cloneJsonRecord, isJsonObject, type JsonRecord } from '../safe-json.js';

const TABLE = 'safety_transactions';
const MAX_OPEN = 20;

export type TransactionStatus =
  | 'open' | 'applying' | 'committed' | 'rolled_back'
  | 'rollback_failed' | 'aborted' | 'recovered' | 'unrecoverable';

export type TransactionFix = FixDescriptor;

export interface SafetyTransaction {
  id: string;
  label: string;
  status: TransactionStatus;
  startedAt: number;
  endedAt?: number;
  fixes: TransactionFix[];
  snapshot: PreChangeSnapshot;
  preview: ReturnType<typeof previewTransaction>;
  risks: Array<{ type: string; risk: unknown; summary: unknown }>;
  userConfirmed: boolean;
  results: Array<{ fix: TransactionFix; result: unknown }>;
  rollback?: unknown;
}

export interface TransactionEngineOptions {
  readonly db?: JsonDb;
  readonly applyFn?: (fix: FixDescriptor, opts?: ApplyFixOptions) => Promise<FixResult>;
  readonly journal?: AuditJournal;
}

function txnId(): string {
  return `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

const TRANSACTION_STATUSES = new Set<TransactionStatus>([
  'open', 'applying', 'committed', 'rolled_back',
  'rollback_failed', 'aborted', 'recovered', 'unrecoverable',
]);

function isTransactionStatus(value: unknown): value is TransactionStatus {
  return typeof value === 'string' && TRANSACTION_STATUSES.has(value as TransactionStatus);
}

function transactionFix(value: unknown): TransactionFix | null {
  if (!isJsonObject(value) || typeof value.type !== 'string') return null;
  if (value.params === undefined) return { type: value.type };
  if (value.params === null) return { type: value.type, params: null };
  return isJsonObject(value.params) ? { type: value.type, params: value.params } : null;
}

function hasTransactionShape(value: Record<string, unknown>): boolean {
  const hasIds = typeof value.id === 'string' && typeof value.label === 'string';
  const hasMeta = isTransactionStatus(value.status) && typeof value.startedAt === 'number';
  const hasFixes = Array.isArray(value.fixes);
  const hasResults = Array.isArray(value.results) && Array.isArray(value.risks);
  if (!hasIds || !hasMeta || !hasFixes || !hasResults) return false;
  return isPreChangeSnapshot(value.snapshot) && typeof value.userConfirmed === 'boolean';
}

function transactionRow(value: unknown): SafetyTransaction | null {
  if (!isJsonObject(value) || !hasTransactionShape(value)) return null;
  const fixesRaw = value.fixes as unknown[];
  const risksRaw = value.risks as unknown[];
  const resultsRaw = value.results as unknown[];
  const fixes = fixesRaw.map(transactionFix);
  if (fixes.some(fix => fix === null)) return null;
  return {
    id: value.id as string,
    label: value.label as string,
    status: value.status as TransactionStatus,
    startedAt: value.startedAt as number,
    ...(typeof value.endedAt === 'number' ? { endedAt: value.endedAt } : {}),
    fixes: fixes.filter((fix): fix is TransactionFix => fix !== null),
    snapshot: value.snapshot as PreChangeSnapshot,
    preview: previewTransaction(fixesRaw),
    risks: risksRaw.flatMap((risk) => isJsonObject(risk) && typeof risk.type === 'string'
      ? [{ type: risk.type, risk: risk.risk, summary: risk.summary }]
      : []),
    userConfirmed: value.userConfirmed as boolean,
    results: resultsRaw.flatMap((result) => {
      if (!isJsonObject(result)) return [];
      const fix = transactionFix(result.fix);
      return fix ? [{ fix, result: result.result }] : [];
    }),
    ...(value.rollback !== undefined ? { rollback: value.rollback } : {}),
  };
}

async function readTransactions(db: JsonDb): Promise<SafetyTransaction[]> {
  return (await db.readTable(TABLE)).flatMap((row) => {
    const transaction = transactionRow(row);
    return transaction ? [transaction] : [];
  });
}

async function writeTransactions(db: JsonDb, rows: readonly SafetyTransaction[]): Promise<void> {
  const serialized: JsonRecord[] = rows.flatMap((row) => {
    const value = cloneJsonRecord(row);
    return value ? [value] : [];
  });
  await db.writeTable(TABLE, serialized);
}

export class SettingsTransactionEngine {
  db: JsonDb;
  applyFn: (fix: FixDescriptor, opts?: ApplyFixOptions) => Promise<FixResult>;
  journal: AuditJournal;

  constructor({
    db = CODEX_DB,
    applyFn = applyFixDescriptor,
    journal = auditJournal,
  }: TransactionEngineOptions = {}) {
    this.db = db;
    this.applyFn = applyFn;
    this.journal = journal;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async begin({
    fixes = [],
    label = 'transaction',
    userConfirmed = false,
  }: {
    fixes?: TransactionFix[];
    label?: string;
    userConfirmed?: boolean;
  } = {}): Promise<{ success: boolean; error?: string; transaction?: SafetyTransaction }> {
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
    const txn: SafetyTransaction = {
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
    const rows = await readTransactions(this.db);
    rows.push(txn);
    await writeTransactions(this.db, rows.slice(-MAX_OPEN * 4));
    await this.journal.append({
      kind: 'transaction.begin',
      transactionId: txn.id,
      label,
      fixCount: fixes.length,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(preview)).digest('hex'),
    });
    return { success: true, transaction: txn };
  }

  async commit(
    transactionId: string,
    { userConfirmed = true }: { userConfirmed?: boolean } = {},
  ): Promise<{ success: boolean; error?: string; transaction?: SafetyTransaction; rollback?: unknown }> {
    await this.init();
    const rows = await readTransactions(this.db);
    const txn = rows.find(r => r.id === transactionId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    if (txn.status !== 'open') return { success: false, error: `Transaction ${txn.status}` };

    txn.status = 'applying';
    txn.userConfirmed = userConfirmed;
    await writeTransactions(this.db, rows);

    const results: Array<{ fix: TransactionFix; result: FixResult }> = [];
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
      // authSession defaults to sensitiveAuth inside restorePreChangeSnapshot (H-01).
      const rollback = await restorePreChangeSnapshot(txn.snapshot);
      // Status reflects whether restore actually succeeded — never claim rolled_back on failure.
      txn.status = rollback.success === true ? 'rolled_back' : 'rollback_failed';
      txn.rollback = rollback;
      txn.results = results;
      txn.endedAt = Date.now();
      await writeTransactions(this.db, rows);
      await this.journal.append({
        kind: 'transaction.rollback',
        transactionId: txn.id,
        reason: 'apply_failure',
        success: rollback.success === true,
        resultHash: crypto.createHash('sha256').update(JSON.stringify(rollback)).digest('hex'),
      });
      return { success: false, transaction: txn, rollback };
    }

    txn.status = 'committed';
    txn.results = results;
    txn.endedAt = Date.now();
    await writeTransactions(this.db, rows);
    await this.journal.append({
      kind: 'transaction.commit',
      transactionId: txn.id,
      fixCount: txn.fixes.length,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(results)).digest('hex'),
    });
    return { success: true, transaction: txn };
  }

  async abort(transactionId: string): Promise<{ success: boolean; error?: string; transaction?: SafetyTransaction }> {
    await this.init();
    const rows = await readTransactions(this.db);
    const txn = rows.find(r => r.id === transactionId);
    if (!txn) return { success: false, error: 'Unknown transaction' };
    txn.status = 'aborted';
    txn.endedAt = Date.now();
    await writeTransactions(this.db, rows);
    await this.journal.append({ kind: 'transaction.abort', transactionId });
    return { success: true, transaction: txn };
  }

  async list({ limit = 20 }: { limit?: number } = {}): Promise<SafetyTransaction[]> {
    await this.init();
    const rows = await readTransactions(this.db);
    return rows.slice(-limit).reverse();
  }

  async getOpen(): Promise<SafetyTransaction[]> {
    const rows = await this.list({ limit: MAX_OPEN });
    return rows.filter(r => r.status === 'open' || r.status === 'applying');
  }

  async get(id: string): Promise<SafetyTransaction | null> {
    const rows = await this.list({ limit: MAX_OPEN * 4 });
    return rows.find(r => r.id === id) ?? null;
  }
}

export default new SettingsTransactionEngine();
