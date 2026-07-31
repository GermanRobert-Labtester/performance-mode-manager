// Typed tamper-evident privilege escalation audit trail.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord, type JsonRecord } from '../safe-json.js';

const TABLE = 'privilege_audit';

export interface ChainAuditEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly fn: string;
  readonly args: string;
  readonly pid: number;
  readonly uid: number;
  readonly verification: unknown;
  readonly prevHash: string;
  readonly chainHash: string;
}

export class PrivilegeAuditTrail {
  readonly db: JsonDb;
  private lastHash: string;

  constructor({ db = CODEX_DB }: { readonly db?: JsonDb } = {}) {
    this.db = db;
    this.lastHash = 'GENESIS';
  }

  async init(): Promise<void> {
    await this.db.init();
    const rows = await this.db.readTable(TABLE);
    const chainHash = rows.at(-1)?.chainHash;
    if (typeof chainHash === 'string') this.lastHash = chainHash;
  }

  async record({ fn, args = [], uid = process.getuid?.() ?? 0, verification = null }: {
    readonly fn: string;
    readonly args?: readonly unknown[];
    readonly uid?: number;
    readonly verification?: unknown;
  }): Promise<ChainAuditEntry> {
    await this.init();
    const base = {
      id: `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      fn,
      args: JSON.stringify(cloneJsonRecord({ args })?.args ?? []).slice(0, 512),
      pid: process.pid,
      uid,
      verification: cloneJsonRecord({ verification })?.verification ?? null,
      prevHash: this.lastHash,
    };
    const entry: ChainAuditEntry = {
      ...base,
      chainHash: crypto.createHash('sha256')
        .update(`${base.prevHash}|${base.timestamp}|${base.fn}|${base.args}`)
        .digest('hex'),
    };
    this.lastHash = entry.chainHash;
    await this.db.insert(TABLE, cloneJsonRecord(entry) ?? {});
    return entry;
  }

  async verifyChain() {
    const rows = await this.db.readTable(TABLE);
    let prev = 'GENESIS';
    for (const row of rows) {
      const missingCore =
        typeof row.timestamp !== 'number' ||
        typeof row.fn !== 'string' ||
        typeof row.args !== 'string';
      const missingHashes =
        typeof row.prevHash !== 'string' ||
        typeof row.chainHash !== 'string';
      if (missingCore || missingHashes) {
        return { valid: false, at: typeof row.id === 'string' ? row.id : 'malformed' };
      }
      const expected = crypto.createHash('sha256')
        .update(`${prev}|${row.timestamp}|${row.fn}|${row.args}`)
        .digest('hex');
      if (row.prevHash !== prev || row.chainHash !== expected) return { valid: false, at: row.id };
      prev = row.chainHash;
    }
    return { valid: true, entries: rows.length };
  }

  async list({ limit = 100 }: { readonly limit?: number } = {}): Promise<JsonRecord[]> {
    return this.db.query(TABLE, () => true, {
      sort: (a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0),
      limit,
    });
  }
}

export default new PrivilegeAuditTrail();
