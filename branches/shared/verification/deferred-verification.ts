// Post-reboot deferred verification queue.

import CODEX_DB, { type JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord, isJsonObject, type JsonRecord } from '../safe-json.js';
import type { KernelInterface } from '../testing/kernel-interface.js';
import { parsePreActionSnapshot, type PreActionSnapshot } from './pre-action-snapshot.js';
import { parseVerificationSpec, type VerificationSpec } from './verification-contracts.js';
import { runVerification, type VerificationResult } from './verification-runner.js';

const TABLE = 'pending_verifications';

export interface DeferredVerificationOptions {
  db?: JsonDb;
  kernel: KernelInterface;
  stabiliseSec?: number;
}

export interface DeferredVerificationInput {
  actionId: string;
  actionType: string;
  spec: VerificationSpec;
  preSnapshot: PreActionSnapshot | null;
  params: JsonRecord;
}

export interface DeferredVerificationRow extends DeferredVerificationInput {
  id: string;
  createdAt: number;
  status: 'pending';
}

export interface DeferredVerificationResult {
  actionId: string;
  status: 'passed' | 'failed';
  verification: VerificationResult;
  regression: boolean;
}

function hasPendingMeta(value: Record<string, unknown>): boolean {
  const hasIds = typeof value.id === 'string'
    && typeof value.actionId === 'string'
    && typeof value.actionType === 'string';
  return hasIds && typeof value.createdAt === 'number' && value.status === 'pending';
}

function parsePendingRow(value: unknown): DeferredVerificationRow | null {
  if (!isJsonObject(value) || !hasPendingMeta(value)) return null;
  const spec = parseVerificationSpec(value.spec);
  const preSnapshot = value.preSnapshot == null ? null : parsePreActionSnapshot(value.preSnapshot);
  const params = cloneJsonRecord(value.params);
  const snapshotOk = value.preSnapshot == null || Boolean(preSnapshot);
  if (!spec || !params || !snapshotOk) return null;
  return {
    id: value.id as string,
    actionId: value.actionId as string,
    actionType: value.actionType as string,
    spec,
    preSnapshot,
    params,
    createdAt: value.createdAt as number,
    status: 'pending',
  };
}

export class DeferredVerificationService {
  declare db: JsonDb;
  declare kernel: KernelInterface;
  declare stabiliseSec: number;

  constructor({ db = CODEX_DB, kernel, stabiliseSec = 60 }: DeferredVerificationOptions) {
    this.db = db;
    this.kernel = kernel;
    this.stabiliseSec = stabiliseSec;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async enqueue(input: DeferredVerificationInput): Promise<JsonRecord> {
    await this.init();
    const row = cloneJsonRecord({
      id: `${Date.now()}-${input.actionId}`,
      ...input,
      createdAt: Date.now(),
      status: 'pending',
    });
    if (!row) throw new TypeError('Deferred verification is not JSON serializable');
    return this.db.insert(TABLE, row);
  }

  async listPending(): Promise<DeferredVerificationRow[]> {
    await this.init();
    const rows = await this.db.query(TABLE, (row) => row.status === 'pending');
    return rows
      .map(parsePendingRow)
      .filter((row): row is DeferredVerificationRow => row !== null)
      .sort((left, right) => left.createdAt - right.createdAt);
  }

  async processPending({
    notify,
  }: { notify?: (payload: DeferredVerificationResult) => void } = {}): Promise<
    DeferredVerificationResult[]
  > {
    await this.init();
    if (this.stabiliseSec > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.stabiliseSec * 1_000));
    }
    const pending = await this.listPending();
    const results: DeferredVerificationResult[] = [];
    for (const row of pending) {
      const verification = await runVerification(row.spec, {
        kernel: this.kernel,
        params: row.params,
        preSnapshot: row.preSnapshot,
      });
      const status = verification.passed ? 'passed' : 'failed';
      const patch = cloneJsonRecord({ status, verification, completedAt: Date.now() });
      if (!patch) throw new TypeError('Verification result is not JSON serializable');
      await this.db.update(TABLE, (candidate) => candidate.id === row.id, patch);
      const payload: DeferredVerificationResult = {
        actionId: row.actionId,
        status,
        verification,
        regression: !verification.passed,
      };
      results.push(payload);
      notify?.(payload);
    }
    return results;
  }
}

export default DeferredVerificationService;
