// Privilege escalation audit trail — every typed pkexec/sudo/capability path is logged.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord, type JsonRecord } from '../safe-json.js';

const TABLE = 'privilege_audit';
const MAX = 5000;

export interface PrivilegeAuditInput {
  readonly command?: unknown;
  readonly args?: readonly unknown[];
  readonly reason?: string | null;
  readonly requestedBy?: string;
  readonly granted?: boolean | null;
  readonly exitCode?: number | null;
  readonly durationMs?: number | null;
  readonly metadata?: unknown;
}
export interface PrivilegeAuditEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly command: string;
  readonly args: string[];
  readonly reason: string | null;
  readonly requestedBy: string;
  readonly granted: boolean | null;
  readonly exitCode: number | null;
  readonly durationMs: number | null;
  readonly metadata: JsonRecord;
}

function entryFromRecord(value: unknown): PrivilegeAuditEntry | null {
  const row = cloneJsonRecord(value);
  if (!row || typeof row.id !== 'string' || typeof row.timestamp !== 'number') return null;
  return {
    id: row.id,
    timestamp: row.timestamp,
    command: typeof row.command === 'string' ? row.command : '',
    args: Array.isArray(row.args) ? row.args.filter((arg): arg is string => typeof arg === 'string') : [],
    reason: typeof row.reason === 'string' ? row.reason : null,
    requestedBy: typeof row.requestedBy === 'string' ? row.requestedBy : 'user',
    granted: typeof row.granted === 'boolean' ? row.granted : null,
    exitCode: typeof row.exitCode === 'number' ? row.exitCode : null,
    durationMs: typeof row.durationMs === 'number' ? row.durationMs : null,
    metadata: cloneJsonRecord(row.metadata) ?? {},
  };
}

export class PrivilegeAuditTrail {
  readonly db: JsonDb;

  constructor({ db = CODEX_DB }: { readonly db?: JsonDb } = {}) {
    this.db = db;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async record({
    command,
    args = [],
    reason,
    requestedBy = 'user',
    granted = null,
    exitCode = null,
    durationMs = null,
    metadata = {},
  }: PrivilegeAuditInput = {}): Promise<PrivilegeAuditEntry> {
    await this.init();
    const row: PrivilegeAuditEntry = {
      id: `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      command: String(command ?? ''),
      args: Array.isArray(args) ? args.map(String) : [],
      reason: reason ?? null,
      requestedBy,
      granted,
      exitCode,
      durationMs,
      metadata: cloneJsonRecord(metadata) ?? {},
    };
    const rows = await this.db.readTable(TABLE);
    rows.push(cloneJsonRecord(row) ?? {});
    await this.db.writeTable(TABLE, rows.slice(-MAX));
    return row;
  }

  async list({ limit = 100, since }: { readonly limit?: number; readonly since?: number } = {}): Promise<PrivilegeAuditEntry[]> {
    await this.init();
    const rows = await this.db.query(
      TABLE,
      r => since == null || (typeof r.timestamp === 'number' && r.timestamp >= since),
      { sort: (a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0), limit },
    );
    return rows.map(entryFromRecord).filter((row): row is PrivilegeAuditEntry => row !== null);
  }

  /** Wrap a privileged async function with automatic audit bookends. */
  async wrap<T>(fn: () => Promise<T>, meta: PrivilegeAuditInput = {}): Promise<T> {
    const start = Date.now();
    let granted = false;
    let exitCode = 0;
    try {
      const result = await fn();
      const resultRecord = typeof result === 'object' && result !== null ? Object.fromEntries(Object.entries(result)) : {};
      // Privilege was obtained if the call did not throw. Operation success is
      // tracked separately via exitCode so a failed privileged write is still audited.
      granted = true;
      exitCode = typeof resultRecord.code === 'number'
        ? resultRecord.code
        : (resultRecord.success === false ? 1 : 0);
      await this.record({
        ...meta,
        granted,
        exitCode,
        durationMs: Date.now() - start,
      });
      return result;
    } catch (error: unknown) {
      const details = typeof error === 'object' && error !== null ? Object.fromEntries(Object.entries(error)) : {};
      exitCode = details.code === 'EPERM' ? 1 : (typeof details.code === 'number' ? details.code : 1);
      await this.record({
        ...meta,
        granted: false,
        exitCode,
        durationMs: Date.now() - start,
        metadata: {
          ...(cloneJsonRecord(meta.metadata) ?? {}),
          error: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  }

  async summary() {
    const rows = await this.list({ limit: MAX });
    const granted = rows.filter(r => r.granted).length;
    const denied = rows.filter(r => r.granted === false).length;
    return {
      total: rows.length,
      granted,
      denied,
      last: rows[0] ?? null,
    };
  }
}

export default new PrivilegeAuditTrail();
