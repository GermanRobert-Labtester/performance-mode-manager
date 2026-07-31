// Lightweight JSON-backed persistence with SQLite-shaped tables.
// Avoids a native SQLite dependency while keeping the schema the product uses.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { cloneJsonRecord, type JsonRecord } from '../safe-json.js';

const DEFAULT_DB_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'codex-db');
const SAFE_TABLE_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const PERSISTED_ROW_LIMITS = {
  maxDepth: 32,
  maxNodes: 100_000,
  maxStringLength: 1_048_576,
};

function normalizePersistedRow(value: unknown): JsonRecord | null {
  return cloneJsonRecord(value, PERSISTED_ROW_LIMITS);
}

export interface JsonDbOptions {
  dir?: string;
  tables?: Record<string, JsonRecord[]>;
}

export interface QueryOptions {
  limit?: number;
  sort?: (left: JsonRecord, right: JsonRecord) => number;
}

export class JsonDb {
  declare dir: string;
  declare tables: Record<string, JsonRecord[]>;

  constructor({ dir = DEFAULT_DB_DIR, tables = {} }: JsonDbOptions = {}) {
    this.dir = dir;
    this.tables = { ...tables };
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    for (const name of Object.keys(this.tables)) {
      const file = this.#file(name);
      try {
        await fs.access(file);
      } catch {
        await this.#writeAtomic(file, this.tables[name] ?? []);
      }
    }
  }

  #file(table: string): string {
    if (!SAFE_TABLE_NAME.test(table)) throw new Error(`Invalid JSON table name: ${table}`);
    return path.join(this.dir, `${table}.json`);
  }

  async #writeAtomic(file: string, rows: readonly JsonRecord[]): Promise<void> {
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(rows, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, file);
  }

  async readTable(table: string): Promise<JsonRecord[]> {
    try {
      const raw = await fs.readFile(this.#file(table), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const rows: JsonRecord[] = [];
      for (const value of parsed) {
        const row = normalizePersistedRow(value);
        if (row) rows.push(row);
      }
      return rows;
    } catch {
      return [];
    }
  }

  async writeTable(table: string, rows: readonly JsonRecord[]): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const normalized: JsonRecord[] = [];
    for (const value of rows) {
      const row = normalizePersistedRow(value);
      if (!row) throw new TypeError(`Table ${table} contains a non-JSON row`);
      normalized.push(row);
    }
    await this.#writeAtomic(this.#file(table), normalized);
  }

  async insert(table: string, row: JsonRecord): Promise<JsonRecord> {
    const normalized = normalizePersistedRow(row);
    if (!normalized) throw new TypeError(`Table ${table} row is not JSON data`);
    const rows = await this.readTable(table);
    rows.push(normalized);
    await this.writeTable(table, rows);
    return normalized;
  }

  async update(
    table: string,
    predicate: (row: JsonRecord) => boolean,
    patch: JsonRecord,
  ): Promise<number> {
    const normalizedPatch = normalizePersistedRow(patch);
    if (!normalizedPatch) throw new TypeError(`Table ${table} patch is not JSON data`);
    const rows = await this.readTable(table);
    let changed = 0;
    const next = rows.map((row) => {
      if (!predicate(row)) return row;
      changed += 1;
      return { ...row, ...normalizedPatch };
    });
    if (changed) await this.writeTable(table, next);
    return changed;
  }

  async query(
    table: string,
    predicate: (row: JsonRecord) => boolean = () => true,
    { limit = Infinity, sort }: QueryOptions = {},
  ): Promise<JsonRecord[]> {
    let rows = (await this.readTable(table)).filter(predicate);
    if (sort) rows = rows.sort(sort);
    if (Number.isFinite(limit)) rows = rows.slice(0, Math.max(0, Math.trunc(limit)));
    return rows;
  }
}

export const CODEX_DB = new JsonDb({
  tables: {
    action_log: [],
    system_snapshots: [],
    pending_verifications: [],
    privilege_audit: [],
    agent_sessions: [],
    session_events: [],
    safety_transactions: [],
  },
});

export default CODEX_DB;
