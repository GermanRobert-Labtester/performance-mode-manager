// Tamper-evident privilege escalation audit trail.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';

const TABLE = 'privilege_audit';

export class PrivilegeAuditTrail {
  constructor({ db = CODEX_DB } = {}) {
    this.db = db;
    this._lastHash = 'GENESIS';
  }

  async init() {
    await this.db.init();
    const rows = await this.db.readTable(TABLE);
    if (rows.length) this._lastHash = rows[rows.length - 1].chainHash;
  }

  async record({ fn, args = [], uid = process.getuid?.() ?? 0, verification = null }) {
    await this.init();
    const entry = {
      id: `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      fn,
      args: JSON.stringify(args).slice(0, 512),
      pid: process.pid,
      uid,
      verification,
      prevHash: this._lastHash,
    };
    entry.chainHash = crypto.createHash('sha256')
      .update(`${entry.prevHash}|${entry.timestamp}|${entry.fn}|${entry.args}`)
      .digest('hex');
    this._lastHash = entry.chainHash;
    await this.db.insert(TABLE, entry);
    return entry;
  }

  async verifyChain() {
    const rows = await this.db.readTable(TABLE);
    let prev = 'GENESIS';
    for (const row of rows) {
      const expected = crypto.createHash('sha256')
        .update(`${prev}|${row.timestamp}|${row.fn}|${row.args}`)
        .digest('hex');
      if (row.prevHash !== prev || row.chainHash !== expected) return { valid: false, at: row.id };
      prev = row.chainHash;
    }
    return { valid: true, entries: rows.length };
  }

  async list({ limit = 100 } = {}) {
    return this.db.query(TABLE, () => true, { sort: (a, b) => b.timestamp - a.timestamp, limit });
  }
}

export default new PrivilegeAuditTrail();