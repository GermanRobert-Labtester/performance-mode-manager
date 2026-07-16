// Privilege escalation audit trail — every pkexec/sudo/capability path is logged.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';

const TABLE = 'privilege_audit';
const MAX = 5000;

export class PrivilegeAuditTrail {
  constructor({ db = CODEX_DB } = {}) {
    this.db = db;
  }

  async init() {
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
  } = {}) {
    await this.init();
    const row = {
      id: `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      command: String(command ?? ''),
      args: Array.isArray(args) ? args.map(String) : [],
      reason: reason ?? null,
      requestedBy,
      granted,
      exitCode,
      durationMs,
      metadata,
    };
    const rows = await this.db.readTable(TABLE);
    rows.push(row);
    await this.db.writeTable(TABLE, rows.slice(-MAX));
    return row;
  }

  async list({ limit = 100, since } = {}) {
    await this.init();
    return this.db.query(
      TABLE,
      r => since == null || r.timestamp >= since,
      { sort: (a, b) => b.timestamp - a.timestamp, limit }
    );
  }

  /** Wrap a privileged async function with automatic audit bookends. */
  async wrap(fn, meta = {}) {
    const start = Date.now();
    let granted = false;
    let exitCode = 0;
    try {
      const result = await fn();
      granted = result?.success !== false;
      exitCode = result?.code ?? (granted ? 0 : 1);
      await this.record({
        ...meta,
        granted,
        exitCode,
        durationMs: Date.now() - start,
      });
      return result;
    } catch (e) {
      exitCode = e?.code === 'EPERM' ? 1 : (typeof e?.code === 'number' ? e.code : 1);
      await this.record({
        ...meta,
        granted: false,
        exitCode,
        durationMs: Date.now() - start,
        metadata: { ...(meta.metadata ?? {}), error: e?.message },
      });
      throw e;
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
