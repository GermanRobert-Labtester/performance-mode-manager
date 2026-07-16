// Lightweight JSON-backed persistence with SQLite-shaped tables.
// Avoids a native SQLite dependency while keeping the schema the brainstorm describes.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';

const DEFAULT_DB_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'codex-db');

export class JsonDb {
  constructor({ dir = DEFAULT_DB_DIR, tables = {} } = {}) {
    this.dir = dir;
    this.tables = { ...tables };
  }

  async init() {
    await fs.mkdir(this.dir, { recursive: true });
    for (const name of Object.keys(this.tables)) {
      const file = this.#file(name);
      try {
        await fs.access(file);
      } catch {
        await fs.writeFile(file, JSON.stringify(this.tables[name], null, 2));
      }
    }
  }

  #file(table) {
    return path.join(this.dir, `${table}.json`);
  }

  async readTable(table) {
    try {
      const raw = await fs.readFile(this.#file(table), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async writeTable(table, rows) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.#file(table), JSON.stringify(rows, null, 2));
  }

  async insert(table, row) {
    const rows = await this.readTable(table);
    rows.push(row);
    await this.writeTable(table, rows);
    return row;
  }

  async update(table, predicate, patch) {
    const rows = await this.readTable(table);
    let changed = 0;
    const next = rows.map(r => {
      if (!predicate(r)) return r;
      changed += 1;
      return { ...r, ...patch };
    });
    if (changed) await this.writeTable(table, next);
    return changed;
  }

  async query(table, predicate = () => true, { limit = Infinity, sort } = {}) {
    let rows = (await this.readTable(table)).filter(predicate);
    if (sort) rows = rows.sort(sort);
    if (Number.isFinite(limit)) rows = rows.slice(0, limit);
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